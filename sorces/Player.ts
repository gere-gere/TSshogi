interface Player {
  getNextTe(k: Kyokumen): Te;
}

/* 入力ルール
  1）盤上の駒を動かす場合、移動元の位置を二桁の数字で
　　続けて移動先の位置を二桁の数字で、合わせて四桁の数字で入力する。
    初手２六歩の場合は「2726」となる。
  2)成る時は末尾に「*」を付ける。
    ２三歩成の場合は「2423*」となる。
    なお、３一歩のような「必ず成るしかない指し手」は
    「*」がなくても成るものとして扱われる。
  3)持駒を打つ際は移動元の代わりに先頭二桁で駒種を表す。
    ３三角打の場合は「0633」となる。
  4)投了の際は「%TORYO」と入力する。
  5)デバッグ用：「p」で合法手一覧を生成
*/

class Human implements Player {
  getNextTe(k: Kyokumen): Te {
    // 指し手を格納する変数。投了で初期化済。
    // 正しい入力があれば合法手で書き換えられる。
    let te: Te = Te.toryo();

    // まずは合法手の生成
    const legalTe: Te[] = GenerateMoves.generateLegalMoves(k);

    do {
      console.log(k.teban === SENTE ? '先手番です\n' : '後手番です\n');

      // 入力待ち
      let input: string = readlineSync.question('move?: ');
      
      // 入力が投了であれば投了となる手を生成して終了
      if(input.toUpperCase() === '%TORYO') {
        break;
      }
      // コマンドpであれば合法手一覧を出力
      if(input === 'p') {
        let teStr: string = '';
        console.log(`可能手：${legalTe.length}手`);
        for(let i: number = 0; i < legalTe.length; i++) {
          if(i !== 0) teStr += ', ';
          teStr += legalTe[i].toString();
        }
        console.log(teStr);
        continue;
      }

      // 入力内容を解析
      let promote: boolean = false;
      if(input.length === 5) {
        if(input.charAt(4) === '*') {
          promote = true;
        } else {
          console.log('入力内容が不正です（再入力）');
          continue;
        }
      }

      let fromSuji: number = 0, fromDan: number = 0,toSuji: number = 0,toDan: number = 0;
      fromSuji = parseInt(input.charAt(0));
      fromDan = parseInt(input.charAt(1));
      toSuji = parseInt(input.charAt(2));
      toDan = parseInt(input.charAt(3));
      if(Number.isNaN(fromSuji) || Number.isNaN(fromDan) || Number.isNaN(toSuji) || Number.isNaN(toDan)) {
        console.log('入力内容が不正です（再入力）');
        continue;  
      }

      let koma: number = 0;
      // 先頭が0ならば駒打ち
      if(fromSuji === 0) {
        koma = fromDan | k.teban;
        fromDan = 0;
      }
      const from: Position = new Position(fromSuji, fromDan);
      const to: Position = new Position(toSuji, toDan);
      if(fromSuji !== 0) {
        // 駒を打つ手でない場合は駒を取得
        koma = k.getKomaData(from);
        // 不成不可の手（成らないと行き所のない駒になる手）は、
        // 「*」がなくても強制成として扱う
        if(!promote && GenerateMoves.mustPromote(koma, toDan)) {
          promote = true;
        }
      }
      te = new Te(koma, from, to, promote, k.getKomaData(to));
      if(!te.contains(legalTe)) {
        console.log('合法手ではありません（再入力）');
        continue;
      }

      // 全て問題なければループを抜ける
      break;
    } while(true);
    return te;
  }
}

// 思考ルーチンの強さを調整するためのパラメータ
interface SikouConfig {
  // 読み深度（実装済み）
  depth: number;
  // 定跡（計画リスト）を使う手数の上限（対局開始からの手数。先手の初手が1手目）。
  // 0なら定跡を使わない
  josekiMaxTe: number;
  // 詰将棋ルーチン（詰探索）で読む手数の上限。0なら詰将棋ルーチンを使わない（実装済み）
  tsumeDepth: number;
  // 置換表のエントリ数を2の累乗で指定する（20なら約100万エントリ、約20MB）。
  // 0以下なら置換表を使わない。置換表は対局を通して保持される。
  ttBits: number;
  // 投了する評価値の差。探索の評価値がこの値以上のマイナスになったら投了する。
  // 0以下なら投了しない（既定）
  resignEval: number;
}

class Sikou implements Player {
  static readonly INFINITE = 99999;
  // 静止探索で、探索限界からさらに読み進める最大の深さ
  static readonly QS_DEPTH_MAX = 6;
  // この値以上（以下）の評価値は、詰みを表すものとして扱う
  static readonly MATE_BOUND = Sikou.INFINITE - 100;
  // 省略された項目に使われる既定値
  static readonly DEFAULT_CONFIG: SikouConfig = {
    depth: 5,
    josekiMaxTe: 40,
    tsumeDepth: 7,
    ttBits: 20,
    resignEval: 0
  };
  // 投了する場合の評価値の差の目安（おおよそ飛角金をただで取られたくらいの駒損）。
  // 起動時オプション --resign=on で使う
  static readonly RESIGN_EVAL = 5000;

  // ---- 葉の1手詰めチェック ----
  // 探索の葉（静止探索に入る直前）で、次の2つを調べて詰みの評価値を返す。
  //   (1) 手番側に1手詰めがあるか（手番側が攻める側のとき）
  //   (2) 手番側がすでに詰まされているか（直前に指した側が攻める側のとき）
  // 序中盤では空振りが多く重いだけなので、探索の開始時（ルート）に攻める側ごとに
  // 「詰みそうな状況か」を判定し、その探索全体でチェックするかどうかを決める。
  // これから指す手がこの手数以内なら、葉の1手詰めチェックをしない
  static readonly LEAF_MATE_MIN_TESU = 36;
  // 「詰みそう度」（攻め側の持ち駒点＋守り側の玉の退路ボーナス）がこの値以上ならチェックする
  static readonly LEAF_MATE_THRESHOLD = 1100;
  // 詰みそう度を計算するための持ち駒の点数（評価関数の駒の価値とは別。インデックスは駒種）。
  // 金はトドメの駒として高く、角は詰ます状況が多くないため低く、飛は金より少し上とする
  static readonly LEAF_MATE_HAND_VALUE: number[] = [0, 100, 290, 370, 480, 800, 600, 900];
  // 歩は何枚持っていてもこの点数まで
  static readonly LEAF_MATE_FU_MAX = 100;
  // 守り側の玉の退路（移動可能マス）が0マス・1マスのときの加点
  static readonly LEAF_MATE_ESCAPE0_BONUS = 150;
  static readonly LEAF_MATE_ESCAPE1_BONUS = 50;
  // 退路が0マスで、玉の周り8マスのうち攻め側の利きがあるマスがこの数以上なら、
  // 持ち駒に関係なくチェックする（盤上の駒だけで詰む形を拾うため）
  static readonly LEAF_MATE_ATTACKED_SQUARES = 3;

  // 計画手を採用する条件の余裕（通常探索の最善評価から、これだけ低くても採用する）。歩1枚分
  static readonly JOSEKI_MARGIN = 100;
  // 計画手がマージン判定でこの回数却下されたら、計画をやめる
  static readonly JOSEKI_REJECT_MAX = 3;

  private readonly config: SikouConfig;
  // 置換表。使わない設定の場合はnull
  private readonly tt: TranspositionTable | null;

  // ---- 定跡（計画リスト）の状態 ----
  // 計画の準備をしたか（最初のgetNextTeで一度だけ行う）
  private josekiInitialized: boolean = false;
  // 計画を使っている最中か
  private josekiActive: boolean = false;
  // 選んだ戦法
  private josekiPlan: JosekiPlan | null = null;
  // 計画を先頭からたどるカーソル
  private planCursor: PlanCursor | null = null;
  // 今の区間（分岐から次の分岐まで）の手
  private planMoves: Te[] = [];
  // 今の区間の各手を指し終えたか
  private planDone: boolean[] = [];
  // マージン判定で計画手を却下した回数
  private planRejects: number = 0;
  // このプレイヤーが指した手の数
  private ownMoves: number = 0;

  // ---- 葉の1手詰めチェックの状態（探索ごとにルートで設定する） ----
  // [0]：先手が攻める側としてチェックするか（先手番の葉で調べる）、[1]：後手
  private leafMateCheck: boolean[] = [false, false];
  // 計測用：葉の1手詰めチェックを呼んだ回数と、詰みが見つかった回数（探索ごと）
  private leafMateCalls: number = 0;
  private leafMateFound: number = 0;
  // 計測用：葉で「手番側がすでに詰まされているか」を調べた回数と、詰まされていた回数（探索ごと）
  private leafMatedCalls: number = 0;
  private leafMatedFound: number = 0;

  // 一部の項目だけを指定してもよい。省略した項目はDEFAULT_CONFIGの値となる。
  constructor(config: Partial<SikouConfig> = {}) {
    this.config = { ...Sikou.DEFAULT_CONFIG, ...config };
    this.tt = this.config.ttBits > 0 ? new TranspositionTable(this.config.ttBits) : null;
  }

  // 詰みを表す評価値は「根からの深さ」を含んでいるため、
  // 置換表には「その局面からの詰みまでの手数」の形に直して保存する。
  // （同じ局面でも、根からの深さが違えば評価値の見え方が変わるため）
  static toTTScore(score: number, ply: number): number {
    if(score >= Sikou.MATE_BOUND) return score + ply;
    if(score <= -Sikou.MATE_BOUND) return score - ply;
    return score;
  }

  // 置換表から取り出した評価値を、現在の根からの深さに合わせた値に直す
  static fromTTScore(score: number, ply: number): number {
    if(score >= Sikou.MATE_BOUND) return score - ply;
    if(score <= -Sikou.MATE_BOUND) return score + ply;
    return score;
  }

  getNextTe(k: Kyokumen): Te {
    // 局面ハッシュを念のため計算し直す。（盤面を直接書き換えた場合などに
    // 差分更新の結果とずれていても、探索の起点を正しくするため）
    k.initHash();
    if(this.tt !== null) this.tt.newGeneration();
    // 手を格納する変数。投了で初期化しておく。
    const start: number = Date.now();

    // まずルート局面で詰探索を行い、詰みが見つかればその手を指す。
    // （通常の探索は読み深度までしか読めないが、詰探索はそれより深い詰みも読める）
    if(this.config.tsumeDepth > 0) {
      const tsume: Tsume = new Tsume();
      const mateTe: Te | null = tsume.search(k, this.config.tsumeDepth);
      if(mateTe !== null) {
        console.log(`（詰探索：${tsume.foundDepth}手詰め　ノード数：${tsume.nodes}　探索時間：${Date.now() - start} ms）`);
        return mateTe;
      }
    }

    // 葉の1手詰めチェックを、攻める側ごとに行うかどうかを決める
    const leafMateReason: string[] = this.setupLeafMateCheck(k);

    let te: Te = new Te(0, new Position(0, 0), new Position(0, 0), false, Koma.EMPTY);
    const eva = this.negaMax(te, k, -Sikou.INFINITE, Sikou.INFINITE , 0, this.config.depth);
    if(this.leafMateCheck[0] || this.leafMateCheck[1]) {
      console.log(`（葉の1手詰め：先手 ${leafMateReason[0]}　後手 ${leafMateReason[1]}　1手詰め 呼び出し ${this.leafMateCalls}回・詰み ${this.leafMateFound}回　詰まされ 呼び出し ${this.leafMatedCalls}回・詰み ${this.leafMatedFound}回）`);
    }

    // 評価値が投了の基準以下なら投了する（詰まされる評価値も含む）
    if(this.config.resignEval > 0 && eva <= -this.config.resignEval) {
      console.log(`（投了：評価値 ${Math.floor(eva)}　探索時間：${Date.now() - start} ms）`);
      return Te.toryo();
    }

    // 定跡（計画リスト）の手が使えるなら、そちらを優先する
    const planTe: Te | null = this.choosePlanTe(k, te, eva);
    if(planTe !== null) te = planTe;
    this.markPlanDone(te);
    this.ownMoves++;

    const end: number = Date.now();
    console.log(`（探索時間：${end - start} ms　評価値：${Math.floor(eva)}）`);
    return te;
  }

  // ---- 葉の1手詰めチェック ----

  /* 探索の開始時（ルート）に、攻める側ごとに葉の1手詰めチェックを行うかを決め、leafMateCheckに設定する。
    次のAかBのどちらかを満たせば、その側を攻める側としてチェックする。
      A. 攻め側の持ち駒点 ＋ 守り側の玉の退路ボーナス ≥ LEAF_MATE_THRESHOLD
      B. 守り側の玉の退路が0マス、かつ玉の周り8マスのうち攻め側の利きがあるマスが LEAF_MATE_ATTACKED_SQUARES 以上
    ただし、これから指す手が LEAF_MATE_MIN_TESU 手目以内なら、どちらもチェックしない。
    戻り値は表示用の判定結果（[先手, 後手]）。 */
  private setupLeafMateCheck(k: Kyokumen): string[] {
    this.leafMateCheck[0] = false;
    this.leafMateCheck[1] = false;
    this.leafMateCalls = 0;
    this.leafMateFound = 0;
    this.leafMatedCalls = 0;
    this.leafMatedFound = 0;
    if(k.tesu + 1 <= Sikou.LEAF_MATE_MIN_TESU) return ['無効', '無効'];

    const reason: string[] = ['無効', '無効'];
    for(let side: number = 0; side <= 1; side++) {
      const attacker: number = side === 0 ? SENTE : GOTE;
      const defender: number = side === 0 ? GOTE : SENTE;
      const king: Position = k.searchGyoku(defender);
      if(king.suji < 1 || king.suji > 9 || king.dan < 1 || king.dan > 9) continue;

      // 守り側の玉の周り8マス（盤内）について、退路の数と、攻め側の利きがあるマスの数を数える。
      // 退路＝守り側の駒がなく、攻め側の利きもないマス
      let escapes: number = 0;
      let attacked: number = 0;
      for(let direct: number = 0; direct <= 7; direct++) {
        const suji: number = king.suji + Koma.diffSuji[direct];
        const dan: number = king.dan + Koma.diffDan[direct];
        if(suji < 1 || suji > 9 || dan < 1 || dan > 9) continue;
        const isAttacked: boolean = GenerateMoves.isSquareAttacked(k, suji, dan, defender);
        if(isAttacked) attacked++;
        if(!isAttacked && !Koma.isSelf(defender, k.ban[suji][dan])) escapes++;
      }

      // A. 持ち駒と退路による判定
      const hand: number[] = k.hand[side];
      let score: number = Math.min(hand[Koma.FU] * Sikou.LEAF_MATE_HAND_VALUE[Koma.FU], Sikou.LEAF_MATE_FU_MAX);
      for(let komashu: number = Koma.KYO; komashu <= Koma.HI; komashu++) {
        score += hand[komashu] * Sikou.LEAF_MATE_HAND_VALUE[komashu];
      }
      if(escapes === 0) score += Sikou.LEAF_MATE_ESCAPE0_BONUS;
      else if(escapes === 1) score += Sikou.LEAF_MATE_ESCAPE1_BONUS;
      if(score >= Sikou.LEAF_MATE_THRESHOLD) {
        this.leafMateCheck[side] = true;
        reason[side] = `有効(持ち駒 ${score}点)`;
        continue;
      }

      // B. 盤上の駒による判定
      if(escapes === 0 && attacked >= Sikou.LEAF_MATE_ATTACKED_SQUARES) {
        this.leafMateCheck[side] = true;
        reason[side] = `有効(退路0・利き${attacked}マス)`;
      }
    }
    return reason;
  }

  // ---- 定跡（計画リスト） ----

  // 最初の手番で一度だけ呼ばれ、戦法を選んで計画リストを準備する。
  // 自分の駒が初期配置のままの場合（＝対局の最初から指している場合）だけ計画を使う。
  private initJoseki(k: Kyokumen): void {
    this.josekiInitialized = true;
    if(this.config.josekiMaxTe <= 0) return;
    if(!Joseki.isOwnSideInitial(k, k.teban)) return;
    const plan: JosekiPlan | null = Joseki.selectPlan(k.teban);
    if(plan === null) return;
    this.josekiPlan = plan;
    this.planCursor = new PlanCursor(plan, k, k.teban);
    this.josekiActive = true;
    console.log(`（定跡：${plan.name}を選択）`);
  }

  // 計画をやめる（理由を表示する）
  private stopJoseki(reason: string): void {
    this.josekiActive = false;
    const name: string = this.josekiPlan !== null ? this.josekiPlan.name : '';
    console.log(`（定跡：${name}の計画を終了　理由：${reason}）`);
  }

  // 指した手が計画リストの手と同じなら、その手を指し終えたことにする
  // （探索で選んだ手が、たまたま計画の手と同じだった場合も含む）
  private markPlanDone(te: Te): void {
    for(let i: number = 0; i < this.planMoves.length; i++) {
      if(!this.planDone[i] && this.planMoves[i].equals(te)) {
        this.planDone[i] = true;
        return;
      }
    }
  }

  /* 計画リストから指す手を選ぶ。使わない場合は null を返す。
    bestTe, bestEva は通常探索の結果（最善手とその評価値）。
    ・計画リストのうち、まだ指していない手で、今指せる最初の手を候補とする
    ・候補が最善手と同じならそのまま採用
    ・違う場合は、候補を指した後の局面を「最善評価−マージン」を境目に絞った窓で探索し、
      それ以上の評価があれば採用、なければ却下（却下が続いたら計画をやめる）
    ・次の場合は計画をやめる：手数の上限を超えた、王手をかけられている、
      駒の取り合いが起きた（どちらかに持駒がある）、計画を全部指し終えた、
      分岐の条件に当てはまる枝がない */
  private choosePlanTe(k: Kyokumen, bestTe: Te, bestEva: number): Te | null {
    if(!this.josekiInitialized) this.initJoseki(k);
    if(!this.josekiActive) return null;

    // 対局開始からの手数（これから指す手が何手目か）。計画は初期配置から始めているので、
    // 自分の指した手の数から求められる
    const teNum: number = this.ownMoves * 2 + (k.teban === SENTE ? 1 : 2);
    if(teNum > this.config.josekiMaxTe) {
      this.stopJoseki('手数の上限');
      return null;
    }
    if(GenerateMoves.isGyokuAttacked(k, k.teban)) {
      this.stopJoseki('王手をかけられた');
      return null;
    }
    for(let side: number = 0; side < 2; side++) {
      for(let koma: number = Koma.FU; koma <= Koma.HI; koma++) {
        if(k.hand[side][koma] !== 0) {
          this.stopJoseki('駒の取り合いが起きた');
          return null;
        }
      }
    }

    // 今の区間の手をすべて指し終えていたら、次の区間に進む
    // （区間の先頭が分岐なら、ここで今の盤を見て枝を選ぶ）
    while(this.planDone.every(d => d)) {
      const segment: Te[] | null = this.planCursor!.nextSegment(k);
      if(segment === null) {
        this.stopJoseki(this.planCursor!.noBranchMatched ? '分岐の条件に当てはまる枝がない' : '計画を全部指し終えた');
        return null;
      }
      this.planMoves = segment;
      this.planDone = new Array(segment.length).fill(false);
    }

    // 今の区間でまだ指していない手のうち、今指せる最初の手を探す
    const legalTe: Te[] = GenerateMoves.generateLegalMoves(k);
    let candidate: Te | null = null;
    for(let i: number = 0; i < this.planMoves.length && candidate === null; i++) {
      if(this.planDone[i]) continue;
      for(let j: number = 0; j < legalTe.length; j++) {
        if(this.planMoves[i].equals(legalTe[j])) {
          // 取る駒などは実際の局面のものを使うため、合法手のほうを候補にする
          candidate = legalTe[j];
          break;
        }
      }
    }
    // 残っている手がどれも今は指せない（次の手番で指せるようになるかもしれない）
    if(candidate === null) return null;

    // 最善手と同じなら、確認するまでもなく採用
    if(candidate.equals(bestTe)) {
      console.log(`（定跡：${this.josekiPlan!.name}の計画手）`);
      return candidate;
    }

    // 候補を指した後の局面を、境目（最善評価−マージン）に絞った窓で探索する。
    // 相手側から見ると「−境目 以下になるか」を調べることになる
    const threshold: number = bestEva - Sikou.JOSEKI_MARGIN;
    k.move(candidate);
    k.teban = k.teban === SENTE ? GOTE : SENTE;
    const dummy: Te = new Te(0, new Position(0, 0), new Position(0, 0), false, Koma.EMPTY);
    const score: number = -this.negaMax(dummy, k, -threshold, -threshold + 1, 1, this.config.depth);
    k.back(candidate);
    k.teban = k.teban === SENTE ? GOTE : SENTE;

    if(score >= threshold) {
      console.log(`（定跡：${this.josekiPlan!.name}の計画手　最善手の評価値との差は${Sikou.JOSEKI_MARGIN}以内）`);
      return candidate;
    }
    this.planRejects++;
    console.log(`（定跡：計画手 ${candidate.toString().trim()} は評価が低いため見送り（${this.planRejects}回目））`);
    if(this.planRejects >= Sikou.JOSEKI_REJECT_MAX) this.stopJoseki('計画手の見送りが続いた');
    return null;
  }

  // 入れ物となるteを受け取り、評価が最大となるTeを格納する
  // また、その評価値をreturnする
  // ネガαβ法では常に指し手側を正とし、最大評価を求める
  negaMax(te: Te, k: Kyokumen, alpha: number, beta: number, depth: number, depthMax: number): number {
    // 探索深さが最大に達していたら、駒の取り合いが落ち着くまで
    // 静止探索で読み進めた上で評価を行い、探索終了
    if(depth >= depthMax) {
      const side: number = k.teban === SENTE ? 0 : 1;
      // 葉の詰みチェック（2）：直前に指した側（相手）が攻める側としてチェック対象なら、
      // 葉の手番側がすでに詰まされていないかを調べる。
      // 葉では合法手を生成しないため、最後の1手で詰まされた局面も、このチェックがなければ
      // そのまま静止探索で普通の評価値になってしまう。
      // 王手を受けていて逃れる手が1つもなければ、合法手がない場合と同じく詰まされた評価値を返す
      if(this.leafMateCheck[1 - side]) {
        if(GenerateMoves.isGyokuAttacked(k, k.teban)) {
          this.leafMatedCalls++;
          if(!GenerateMoves.hasLegalEvasion(k)) {
            this.leafMatedFound++;
            return -(Sikou.INFINITE - depth);
          }
        }
      }
      // 葉の詰みチェック（1）：手番側が攻める側としてチェック対象なら、1手詰めを調べる。
      // 詰みがあれば、次の手（depth + 1）で詰ませる評価値を返す
      if(this.leafMateCheck[side]) {
        this.leafMateCalls++;
        if(Tsume.hasMateInOne(k)) {
          this.leafMateFound++;
          return Sikou.INFINITE - (depth + 1);
        }
      }
      return this.quiescence(k, alpha, beta, 0);
    }

    // この局面からの残りの探索深さ
    const remaining: number = depthMax - depth;
    // 置換表を参照する。見つかったエントリの最善手は、手の並べ替えで先頭にする。
    const tt: TranspositionTable | null = this.tt;
    let hi: number = 0;
    let lo: number = 0;
    let ttMove: number = 0;
    if(tt !== null) {
      hi = k.keyHi();
      lo = k.keyLo();
      if(tt.probe(hi, lo)) {
        ttMove = tt.hitMove;
        // 十分深く読んだ結果であれば、探索せずにその評価値を使う。
        // ただし根（depth 0）では、指す手を確定させる必要があるため使わない。
        if(depth > 0 && tt.hitDepth >= remaining) {
          const score: number = Sikou.fromTTScore(tt.hitScore, depth);
          if(tt.hitFlag === TranspositionTable.EXACT) return score;
          if(tt.hitFlag === TranspositionTable.LOWER && score >= beta) return score;
          if(tt.hitFlag === TranspositionTable.UPPER && score <= alpha) return score;
        }
      }
    }
    // 探索前のαを保存しておく（置換表に保存する評価値の種類の判定に使う）
    const alphaOrig: number = alpha;

    // まずは合法手の生成
    let legalTe: Te[] = GenerateMoves.generateLegalMoves(k);

    // 合法手がない＝この局面の手番側は詰まされている。
    // 早く詰ませる（遅く詰まされる）ほど評価が高くなるよう、深さを加味する
    if(legalTe.length === 0) {
      return -(Sikou.INFINITE - depth);
    }

    // 良さそうな手から先に読むことで、βカットが起こりやすくなる
    Sikou.orderMoves(legalTe, ttMove);

    // 最大となる候補手の評価値
    let maxEva: number = -Sikou.INFINITE;
    // 合法手の内の一つを一手指してみて、その評価値を取得
    // 評価値が良ければmaxTe、maxEvaを更新
    for(let i: number = 0; i < legalTe.length; i++) {
      const tempTe: Te = legalTe[i];
      k.move(tempTe);
      k.teban = k.teban === SENTE ? GOTE : SENTE;

      // 次の局面の評価値を更に探索する
      // nextTempTeは現時点では次の深さに渡すダミーでしかない（読み筋を表示する際は必要となる
      let nextTempTe: Te = new Te(0, new Position(0, 0), new Position(0, 0), false, Koma.EMPTY);
      const tempEva: number = -this.negaMax(nextTempTe, k, -beta, -alpha, depth + 1, depthMax);
      // 忘れずに局面を戻す
      k.back(tempTe);
      k.teban = k.teban === SENTE ? GOTE : SENTE;
      // 評価値およびαβの更新、βカット
      if(tempEva > maxEva) {
        maxEva = tempEva;
        if(maxEva > alpha) alpha = maxEva;
        te.koma = tempTe.koma;
        te.from = tempTe.from;
        te.to = tempTe.to;
        te.promote = tempTe.promote;
        te.capture = tempTe.capture;
        if(tempEva >= beta) break;
      }
    }
    // （詰みスコアに深さを加味しているため通常は発生しないが、念のための安全策）
    // maxEvaが-INFINITE、つまり何を指しても詰んでいる状態であった場合、
    // teが何も更新されないままreturnしてしまうことになる。
    // それを防ぐために先頭の指し手をteにsetする。
    // （深さ０ではnegaMaxを呼び出す前に詰みチェックが行われているので
    // 少なくとも一つは合法手が存在することが保証されている）
    if (maxEva === -Sikou.INFINITE && legalTe.length !== 0) {
      te.koma = legalTe[0].koma;
      te.from = legalTe[0].from;
      te.to = legalTe[0].to;
      te.promote = legalTe[0].promote;
      te.capture = legalTe[0].capture;
    }

    // 置換表に結果を保存する。
    // 評価値の種類は、探索前のαとβに対する結果の位置で決まる。
    //   α以下：どの手もαを超えられなかった（実際の評価値はこれ以下）
    //   β以上：βカットが起きた（実際の評価値はこれ以上）
    //   その間：正確な評価値
    // 上限の場合は最善手が定まっていないため、手は保存しない。
    if(tt !== null) {
      let flag: number;
      if(maxEva <= alphaOrig) {
        flag = TranspositionTable.UPPER;
      } else if(maxEva >= beta) {
        flag = TranspositionTable.LOWER;
      } else {
        flag = TranspositionTable.EXACT;
      }
      const move: number = flag === TranspositionTable.UPPER ? 0 : TranspositionTable.packMove(te);
      tt.store(hi, lo, remaining, Sikou.toTTScore(maxEva, depth), flag, move);
    }

    // 評価値を返す
    return maxEva;
  }

  // 手の並べ替え（move ordering）の優先度。大きいほど先に読む。
  // ・駒を取る手を最優先とし、取られる駒の価値が高いほど、
  //   また取る側の駒の価値が低いほど優先する（MVV-LVA）
  // ・成る手は、成ることによる駒の価値の増加分だけ優先する
  // ・それ以外（駒を取らない、成らない手）は同順位
  // ttMoveは置換表に保存されていた最善手（packMoveで圧縮したもの、無ければ0）。
  // 一致する手は、他のどの手よりも優先する。
  static scoreMove(te: Te, ttMove: number): number {
    let score: number = 0;
    if(ttMove !== 0 && TranspositionTable.packMove(te) === ttMove) {
      score += 10000000;
    }
    if(te.capture !== Koma.EMPTY) {
      const victim: number = Math.abs(Kyokumen.komaValue[te.capture]);
      const attacker: number = Math.abs(Kyokumen.komaValue[te.koma]);
      score += 100000 + victim * 10 - attacker;
    }
    if(te.promote) {
      const gain: number = Math.abs(Kyokumen.komaValue[te.koma | Koma.PROMOTE])
        - Math.abs(Kyokumen.komaValue[te.koma]);
      score += 1000 + gain;
    }
    return score;
  }

  // 与えられた手のリストを、優先度の高い順にその場で並べ替える。
  // 優先度が同じ手は元の順序を保つ（安定）。
  // リストは短く、同順位の手が多いため、挿入ソートを用いる。
  static orderMoves(list: Te[], ttMove: number = 0): void {
    const n: number = list.length;
    const scores: number[] = new Array(n);
    for(let i: number = 0; i < n; i++) {
      scores[i] = Sikou.scoreMove(list[i], ttMove);
    }
    for(let i: number = 1; i < n; i++) {
      const te: Te = list[i];
      const score: number = scores[i];
      let j: number = i - 1;
      while(j >= 0 && scores[j] < score) {
        list[j + 1] = list[j];
        scores[j + 1] = scores[j];
        j--;
      }
      list[j + 1] = te;
      scores[j + 1] = score;
    }
  }

  // 静止探索。探索深さの限界に達した局面で、駒の取り合いが落ち着くまで
  // 「駒を取る手」だけを読み進めてから評価する（水平線効果の緩和）。
  // 取り合いに加わらない選択（stand pat）も許し、現局面の評価値を下限として扱う。
  // 現状は詰みの検出や王手への対応は行わない。
  quiescence(k: Kyokumen, alpha: number, beta: number, qDepth: number): number {
    const standPat: number = k.teban === SENTE ? k.evaluate() : -k.evaluate();
    if(qDepth >= Sikou.QS_DEPTH_MAX) return standPat;
    if(standPat >= beta) return standPat;
    if(standPat > alpha) alpha = standPat;

    const captures: Te[] = GenerateMoves.generateCaptureMoves(k);
    Sikou.orderMoves(captures);
    let maxEva: number = standPat;
    for(let i: number = 0; i < captures.length; i++) {
      const tempTe: Te = captures[i];
      k.move(tempTe);
      k.teban = k.teban === SENTE ? GOTE : SENTE;
      const tempEva: number = -this.quiescence(k, -beta, -alpha, qDepth + 1);
      k.back(tempTe);
      k.teban = k.teban === SENTE ? GOTE : SENTE;
      if(tempEva > maxEva) {
        maxEva = tempEva;
        if(maxEva > alpha) alpha = maxEva;
        if(tempEva >= beta) break;
      }
    }
    return maxEva;
  }

}