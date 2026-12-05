/* 定跡（序盤の駒組みの計画）を扱うクラス

  戦法ごとに「自分がやりたい手を順番に並べたリスト（計画リスト）」だけを持つ。
  相手の応手を含む定跡手順（局面ハッシュ表）は、応手の分岐が多すぎて
  軽量ライブラリでは現実的でないため、持たない（廃止または、ずっと後回し）。

  ・手はUSI形式で書く（例：７六歩は "7g7f"、成りは末尾に "+"、打つ手は "P*5e"）。
    筋は数字、段は a～i（a が一段目、i が九段目）。
  ・先手用と後手用は別々の計画として、実際の盤の座標で書く（盤を回して流用はしない）。
  ・計画リストは相手の手を含まない。相手が何を指しても、
    リストのうち「今指せる最初の手」を優先して指していく。
  ・相手の駒の配置によって手順を変えたいときは、分岐（PlanBranch）を書く。
    局面全体を照合するのではなく、条件に書いた数マスの駒だけを見る。

  注意：TypeScriptの outFile ではファイルがアルファベット順に連結されるため、
  このファイルは Koma.ts や Kyokumen.ts より先に読み込まれる。
  そのため、static な初期値の中で Koma などの他クラスを参照してはいけない
  （参照はメソッドの中だけで行う）。 */

// 計画の1項目：指す手（USI形式の文字列）か、分岐
type PlanItem = string | PlanBranch;

// 分岐。枝を上から順に調べ、条件をすべて満たした最初の枝の手順に進む。
// 枝の手順を指し終えたら、分岐の後ろに続く手順に合流する。
// どの枝にも当てはまらなければ、そこで計画を終了する。
interface PlanBranch {
  branch: {
    // 条件：「このマスにこの駒がいる」の組（空なら無条件。「それ以外なら」に使う）
    // sq はUSI形式のマス（例：'3d' は３四）、piece はSFENの駒の文字
    // （大文字が先手、小文字が後手。P歩 L香 N桂 S銀 G金 B角 R飛 K玉、成駒は先頭に'+'）
    if: { sq: string, piece: string }[];
    // この枝で指す手順（中にさらに分岐を入れてもよい）
    moves: PlanItem[];
  }[];
}

// 1つの戦法の計画
interface JosekiPlan {
  // 戦法を識別するID
  id: string;
  // 表示用の名前
  name: string;
  // どちらの手番で使う計画か
  side: 'sente' | 'gote';
  // やりたい手の順序つきリスト（USI形式、実際の盤の座標）。分岐を含められる
  plan: PlanItem[];
}

class Joseki {
  // 戦法の一覧
  static readonly PLANS: JosekiPlan[] = [
    {
      id: 'yagura',
      name: '矢倉',
      side: 'sente',
      plan: [
        '7g7f', // ７六歩
        { branch: [
          { if: [{ sq: '3d', piece: 'p' }], // 相手の歩が３四にいるなら
            moves: [
              '6g6f', // ６六歩
              '7i7h', // ７八銀
              '7h7g'  // ７七銀
            ] },
          { if: [], // それ以外なら
            moves: [
              '7i7h', // ７八銀
              '7h7g', // ７七銀
              '6g6f'  // ６六歩
            ] }
        ] },
        // 合流
        '4i5h', // ５八金右
        '5h6g', // ６七金
        '9g9f', // ９六歩
        '6i7h', // ７八金
        '2g2f', // ２六歩
        '8h7i', // ７九角
        '5i6i', // ６九玉
        '5g5f', // ５六歩
        '7i4f', // ４六角
        '6i7i', // ７九玉
        '2f2e', // ２五歩
        '3i3h', // ３八銀
        '3h2g', // ２七銀
        '2g2f'  // ２六銀
      ]
    }
  ];

  // USI形式の駒の文字（打つ手で使う）から駒種への対応
  private static readonly USI_DROP: { [c: string]: number } = {
    P: 1, L: 2, N: 3, S: 4, G: 5, B: 6, R: 7
  };

  /* USI形式の手を「指し手の骨組み」に変換する。
    駒の種類や取る駒は局面によるので、ここでは決めない。
    書式が正しくなければ null を返す。 */
  static parseUsi(usi: string):
    { from: Position, to: Position, promote: boolean, drop: number } | null {
    const toSuji: number = parseInt(usi.charAt(2));
    const toDan: number = usi.charCodeAt(3) - 'a'.charCodeAt(0) + 1;
    if (Number.isNaN(toSuji) || toSuji < 1 || toSuji > 9 || toDan < 1 || toDan > 9) return null;
    const to: Position = new Position(toSuji, toDan);

    // 打つ手（例："P*5e"）
    if (usi.charAt(1) === '*') {
      const drop: number | undefined = Joseki.USI_DROP[usi.charAt(0)];
      if (drop === undefined) return null;
      return { from: new Position(0, 0), to: to, promote: false, drop: drop };
    }

    // 盤上の駒を動かす手（例："7g7f"、"8h2b+"）
    const fromSuji: number = parseInt(usi.charAt(0));
    const fromDan: number = usi.charCodeAt(1) - 'a'.charCodeAt(0) + 1;
    if (Number.isNaN(fromSuji) || fromSuji < 1 || fromSuji > 9 || fromDan < 1 || fromDan > 9) return null;
    const from: Position = new Position(fromSuji, fromDan);
    return { from: from, to: to, promote: usi.charAt(4) === '+', drop: 0 };
  }

  // 指定した手番の駒が、すべて初期配置のままかどうか
  // （計画は初期配置から組み始める前提なので、途中局面からは使わない）
  static isOwnSideInitial(k: Kyokumen, teban: number): boolean {
    // 先手から見た初期配置（筋, 段, 駒種）
    const initial: number[][] = [
      [9, 9, Koma.KYO], [8, 9, Koma.KEI], [7, 9, Koma.GIN], [6, 9, Koma.KIN], [5, 9, Koma.OU],
      [4, 9, Koma.KIN], [3, 9, Koma.GIN], [2, 9, Koma.KEI], [1, 9, Koma.KYO],
      [8, 8, Koma.KAK], [2, 8, Koma.HI]
    ];
    for (let suji: number = 1; suji <= 9; suji++) initial.push([suji, 7, Koma.FU]);
    for (let i: number = 0; i < initial.length; i++) {
      const suji: number = teban === SENTE ? initial[i][0] : 10 - initial[i][0];
      const dan: number = teban === SENTE ? initial[i][1] : 10 - initial[i][1];
      if (k.getKoma(suji, dan) !== (teban | initial[i][2])) return false;
    }
    // 持駒があれば、すでに駒の取り合いが起きている
    const hand: number[] = k.hand[teban === SENTE ? 0 : 1];
    for (let koma: number = Koma.FU; koma <= Koma.HI; koma++) {
      if (hand[koma] !== 0) return false;
    }
    return true;
  }

  // 指定した手番用の戦法から1つをランダムに選ぶ。その手番用の戦法がなければ null
  // （後手は相手の初手を見て選ぶ形に今後する）
  static selectPlan(teban: number): JosekiPlan | null {
    const side: string = teban === SENTE ? 'sente' : 'gote';
    const list: JosekiPlan[] = Joseki.PLANS.filter(p => p.side === side);
    if (list.length === 0) return null;
    return list[Math.floor(Math.random() * list.length)];
  }
}


/* 計画を先頭から順にたどるためのカーソル。
  計画を「区間」（分岐から次の分岐までの、手が並んだ部分）ごとに取り出す。
  分岐に来たら、実際の局面の盤を見て枝を選び、その枝の中へ進む。
  枝の手順が尽きたら、分岐の後ろ（合流先）に戻って続ける。

  取り出した手は、自分の手だけを指していく仮の盤（work）の上で再生して、
  各手で動かす駒の種類を確定させる（照合のときに「その場所に期待した駒があるか」を
  確かめるため。これがないと、例えば銀が動いた後のマスに玉が来たとき、
  銀の手のつもりが玉の手と一致してしまう）。 */
class PlanCursor {
  // たどっている途中の手順と、その中の次の位置。末尾が今いる手順（枝の中なら枝の手順）
  private stack: { items: PlanItem[], index: number }[] = [];
  // 自分の手だけを指していく仮の盤
  private work: Kyokumen;
  // 分岐の条件に当てはまる枝がなかったか
  noBranchMatched: boolean = false;

  constructor(private plan: JosekiPlan, k: Kyokumen, private teban: number) {
    this.work = k.clone();
    this.stack.push({ items: plan.plan, index: 0 });
  }

  /* 次の区間の手を取り出す。計画の終わりに来たら null を返す。
    実際の局面 k は、区間の先頭に分岐があったときの条件判定に使う。
    （分岐の直後に分岐がある場合などは、手が0個の区間を返すことがある） */
  nextSegment(k: Kyokumen): Te[] | null {
    const result: Te[] = [];
    while (this.stack.length > 0) {
      const top = this.stack[this.stack.length - 1];
      // この手順を最後までたどったら、1つ外側（合流先）に戻る
      if (top.index >= top.items.length) {
        this.stack.pop();
        continue;
      }
      const item: PlanItem = top.items[top.index];
      if (typeof item === 'string') {
        top.index++;
        const te: Te | null = this.replay(item);
        if (te === null) {
          // データの誤りで再生できない。ここで計画を終える
          this.stack = [];
          break;
        }
        result.push(te);
        continue;
      }
      // 分岐：取り出し済みの手があれば、それを指し終えてから判定する
      if (result.length > 0) return result;
      top.index++;
      const chosen = item.branch.find(b => b.if.every(c => PlanCursor.matches(k, c.sq, c.piece)));
      if (chosen === undefined) {
        this.noBranchMatched = true;
        this.stack = [];
        break;
      }
      this.stack.push({ items: chosen.moves, index: 0 });
    }
    return result.length > 0 ? result : null;
  }

  // 計画の手を仮の盤の上で指してみて、動かす駒の種類などを確定させた手を返す
  private replay(usi: string): Te | null {
    const p = Joseki.parseUsi(usi);
    if (p === null) {
      console.log(`（定跡データの書式エラー：${this.plan.name} の "${usi}"）`);
      return null;
    }
    let koma: number;
    if (p.drop !== 0) {
      koma = this.teban | p.drop;
    } else {
      koma = this.work.getKomaData(p.from);
      if (!Koma.isSelf(this.teban, koma)) {
        console.log(`（定跡データの再生エラー：${this.plan.name} の "${usi}" の移動元に自分の駒がない）`);
        return null;
      }
    }
    const te: Te = new Te(koma, p.from, p.to, p.promote, this.work.getKomaData(p.to));
    this.work.move(te);
    return te;
  }

  // SFENの駒の文字（大文字が先手、小文字が後手、成駒は先頭に'+'）を駒の値に変換する
  private static readonly SFEN_KOMA: { [c: string]: number } = {
    P: 1, L: 2, N: 3, S: 4, G: 5, B: 6, R: 7, K: 8
  };

  // 盤のマス sq（USI形式）に、駒 piece（SFENの文字）がいるか
  static matches(k: Kyokumen, sq: string, piece: string): boolean {
    const suji: number = parseInt(sq.charAt(0));
    const dan: number = sq.charCodeAt(1) - 'a'.charCodeAt(0) + 1;
    const promoted: boolean = piece.charAt(0) === '+';
    const c: string = promoted ? piece.charAt(1) : piece.charAt(0);
    const base: number | undefined = PlanCursor.SFEN_KOMA[c.toUpperCase()];
    if (base === undefined) return false;
    const side: number = c === c.toUpperCase() ? SENTE : GOTE;
    const koma: number = side | base | (promoted ? Koma.PROMOTE : 0);
    return k.getKoma(suji, dan) === koma;
  }
}
