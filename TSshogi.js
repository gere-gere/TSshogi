'use strict';
/* グローバル定数 */
// 手番
const SENTE = 0x10;
const GOTE = 0x20;
// 筋を表す文字列の定義
const sujiStr = ['', '１', '２', '３', '４', '５', '６', '７', '８', '９'];
// 段を表す文字列の定義
const danStr = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
// モジュール読み込み
const fs = require('fs');
const readlineSync = require('readline-sync');
// 合法手の候補リストを生成する静的クラス
class GenerateMoves {
  /* 手を指した後に自身の玉に王手がかかっていないか、
      つまり自殺手や王手放置となっていないかをチェックし、取り除く*/
  static removeSelfMate(k, list) {
    const removed = [];
    // Kyokumen.moveは手番を変更しないので、手を指す側の手番はここで固定できる
    const teban = k.teban;
    for (let i = 0; i < list.length; i++) {
      const te = list[i];
      k.move(te);
      const attacked = this.isGyokuAttacked(k, teban);
      // 忘れずに局面を戻しておく
      k.back(te);
      // 直接の利き、飛び利きのいずれも問題なかったのでリストに加える
      if (!attacked) removed.push(te);
    }
    return removed;
  }
  // tebanの側の玉に、相手の駒の利き（王手）があるかを判定する
  // Positionを生成せず、筋と段を数値のまま扱うことで軽量化している
  static isGyokuAttacked(k, teban) {
    const gyokuPosition = k.searchGyoku(teban);
    return this.isSquareAttacked(k, gyokuPosition.suji, gyokuPosition.dan, teban);
  }
  // (suji, dan)のマスに、tebanの相手側の駒が利いているかを判定する。
  // 王手の判定（isGyokuAttacked）のほか、評価関数で相手玉の周りのマスへの利きを数えるのにも使う。
  // 飛び利きを調べる際、teban側の玉はさえぎる駒として扱わない（すり抜ける）。
  // 玉の隣のマスを調べるとき、玉の向こう側から来る飛び利きも、玉の退路を塞いでいると見なすため。
  // 王手の判定では玉のマス自体を調べるので、この扱いは結果に影響しない。
  static isSquareAttacked(k, targetSuji, targetDan, teban) {
    const selfGyoku = teban + Koma.OU;
    // 周辺（桂馬飛びを含む）から相手の駒が利いていたら真
    for (let direct = 0; direct <= 11; direct++) {
      const koma = k.getKoma(targetSuji - Koma.diffSuji[direct], targetDan - Koma.diffDan[direct]);
      if (Koma.isEnemy(teban, koma) && Koma.canMove(koma, direct)) return true;
    }
    // ８方向からの飛び利きがあったら真
    for (let direct = 0; direct <= 7; direct++) {
      const diffSuji = Koma.diffSuji[direct];
      const diffDan = Koma.diffDan[direct];
      let suji = targetSuji - diffSuji;
      let dan = targetDan - diffDan;
      // 盤内にいる間、調べるマスから離れる方向に一マスずつ調べる
      while (suji >= 1 && suji <= 9 && dan >= 1 && dan <= 9) {
        const koma = k.ban[suji][dan];
        if (koma !== Koma.EMPTY && koma !== selfGyoku) {
          // 相手の駒でさえぎられていて、その駒がその方向に飛べるなら利きがある
          if (Koma.isEnemy(teban, koma) && Koma.canJump(koma, direct)) return true;
          // 味方駒、または飛べない相手の駒でさえぎられていたのでこの方向は利きなし
          break;
        }
        // 駒がなかった（またはteban側の玉だった）ので一マス進める
        suji -= diffSuji;
        dan -= diffDan;
      }
    }
    return false;
  }
  // 成らずに指すことができない手（不成不可）かどうかを判定する。
  // 成らないと行き所のない駒になってしまう、次の場合に真を返す。
  //   ・歩と香が、一段目（後手なら九段目）に進む
  //   ・桂が、二段目以上（後手なら八段目以下）に進む
  // komaは動かす駒（先手後手の情報を含む）、toDanは移動先の段。
  static mustPromote(koma, toDan) {
    const komashu = Koma.getKomashu(koma);
    if (komashu !== Koma.FU && komashu !== Koma.KYO && komashu !== Koma.KEI) return false;
    if (Koma.isSente(koma)) {
      return komashu === Koma.KEI ? toDan <= 2 : toDan === 1;
    }
    if (Koma.isGote(koma)) {
      return komashu === Koma.KEI ? toDan >= 8 : toDan === 9;
    }
    return false;
  }
  // 与えられた配列"list"に成、不成を考慮して
  // 生成した候補手を追加する
  static addTe(k, list, teban, koma, from, to) {
    // 先手後手でほぼ同じ処理を二回書きたくないので
    // 先手後手で変化する条件部分だけ前もって変数にしておく
    let dan, fluctuation;
    if (teban === SENTE) {
      dan = 1;
      fluctuation = 1;
    } else {
      dan = 9;
      fluctuation = -1;
    }
    // 不成不可の手（一段目（後手なら九段目）の歩と香、
    // 二段目以上（後手なら八段目以下）の桂）は成りのみ生成
    if (GenerateMoves.mustPromote(koma, to.dan)) {
      const te = new Te(koma, from, to, true, k.getKomaData(to));
      list.push(te);
      return;
    }
    // 三段目以上(後手なら七段目以下)で、成れる駒は
    // 成と不成の両方を生成して追加
    if (
      (to.dan * fluctuation <= (dan + fluctuation * 2) * fluctuation ||
        from.dan * fluctuation <= (dan + fluctuation * 2) * fluctuation) &&
      Koma.canPromote(koma)
    ) {
      const tePromote = new Te(koma, from, to, true, k.getKomaData(to));
      list.push(tePromote);
      const te = new Te(koma, from, to, false, k.getKomaData(to));
      list.push(te);
      return;
    }
    // どれにも該当しない場合は不成のみ生成
    const te = new Te(koma, from, to, false, k.getKomaData(to));
    list.push(te);
  }
  /* 打ち歩詰めになっていないかチェックする
     相手の玉頭に歩を打つ手であった場合、その手で一手すすめて
     generateLegalMovesを実行し、合法手がない場合は
     詰んでいる→打ち歩詰めということになる */
  static isUtifudume(k, te) {
    // 駒を打つ手でなければ打ち歩詰めではない
    if (te.from.suji !== 0) return false;
    // 駒が歩でなければ打ち歩詰めではない
    if (Koma.getKomashu(te.koma) !== Koma.FU) return false;
    // 下準備。手番が入れ替わり立ち代わり必要となるので、最初に取得しておく
    let teban, tebanEnemy;
    if (Koma.isSente(te.koma)) {
      teban = SENTE;
      tebanEnemy = GOTE;
    } else {
      teban = GOTE;
      tebanEnemy = SENTE;
    }
    // 相手の玉と打った歩の位置関係をチェック
    const gyokuPosition = k.searchGyoku(tebanEnemy);
    // 玉頭歩でなければリターン
    if (teban === SENTE) {
      if (gyokuPosition.suji !== te.to.suji || gyokuPosition.dan !== te.to.dan - 1) return false;
    } else {
      if (gyokuPosition.suji !== te.to.suji || gyokuPosition.dan !== te.to.dan + 1) return false;
    }
    // 玉頭歩だった。一手すすめて、相手に逃れる手が1つでもあるかチェック
    // （玉頭歩は王手になっているので、王手を受けている局面専用の hasLegalEvasion が使える）
    k.move(te);
    k.teban = tebanEnemy;
    const canEscape = this.hasLegalEvasion(k);
    // リターン前に忘れずに局面を戻す
    k.back(te);
    k.teban = teban;
    return !canEscape;
  }
  // 盤上の手番側の駒を動かす手を生成し、listに追加する
  // capturesOnlyがtrueの場合は、駒を取る手だけを生成する
  static generateBoardMoves(list, k, capturesOnly) {
    for (let suji = 1; suji <= 9; suji++) {
      const column = k.ban[suji];
      for (let dan = 1; dan <= 9; dan++) {
        const koma = column[dan];
        // 駒が手番側の駒か確認し、手番側の駒であれば動かしてみる
        // （Positionは手番側の駒のマスでだけ生成する）
        if (Koma.isSelf(k.teban, koma)) {
          const from = new Position(suji, dan);
          // 直接動く手を生成
          this.generateOneKomaMoves(list, k, koma, from, capturesOnly);
          // 飛び駒の手を生成
          this.generateOneKomaJumps(list, k, koma, from, capturesOnly);
        }
      }
    }
  }
  // 駒を取る手だけを生成する（静止探索用）
  // 持駒を打つ手は駒を取らないので生成しない。打ち歩詰めのチェックも不要となり、
  // 全合法手を生成するより大幅に軽い。
  static generateCaptureMoves(k) {
    const list = [];
    this.generateBoardMoves(list, k, true);
    // 自殺手や王手放置を除外する
    return this.removeSelfMate(k, list);
  }
  // 与えられた局面における合法手を生成する
  static generateLegalMoves(k) {
    const list = [];
    // 盤上の駒を動かす手を生成
    this.generateBoardMoves(list, k, false);
    // 持駒を打つ手を生成
    // 手番側の持駒を参照する変数を用意
    const hand = k.teban === 0x10 ? k.hand[0] : k.hand[1];
    // 駒を打つ手の移動元。全ての打つ手で共有する（書き換えは行わない）
    const dropFrom = new Position(0, 0);
    // 持駒を歩から飛まで順にチェックする
    for (let koma = Koma.FU; koma <= Koma.HI; koma++) {
      // 該当する駒が持駒になければcontinue
      if (hand[koma] === 0) continue;
      // 盤面を順にチェック
      for (let suji = 1; suji <= 9; suji++) {
        // 駒が歩の場合は二歩チェック
        if (koma === Koma.FU && this.isNifu(k, suji)) continue;
        const column = k.ban[suji];
        for (let dan = 1; dan <= 9; dan++) {
          // 駒が歩、または香の場合は一段目（後手は九段目）に打てない
          if (koma === Koma.FU || koma === Koma.KYO) {
            if (k.teban === SENTE && dan === 1) continue;
            if (k.teban === GOTE && dan === 9) continue;
          }
          // 駒が桂の場合は二段目より上（後手は八段目より下）に打てない
          if (koma === 3) {
            if (k.teban === SENTE && dan <= 2) continue;
            if (k.teban === GOTE && dan >= 8) continue;
          }
          // 空きでないと駒は打てない（Positionの生成より前に判定する）
          if (column[dan] !== Koma.EMPTY) continue;
          // 位置の生成
          const to = new Position(suji, dan);
          // ようやく手の生成
          const te = new Te(k.teban | koma, dropFrom, to, false, Koma.EMPTY);
          // 打ち歩詰めチェック
          if (this.isUtifudume(k, te)) continue;
          // 不成のみなのでaddTeメソッドを使わずに直接push
          list.push(te);
          // なお、持駒から打った駒を減算する処理は
          // Kyokumen.moveメソッドで行われるので、手の生成時点では不要
        }
      }
    }
    // 以上で生成した手のリストから自殺手や王手放置を除外する
    return this.removeSelfMate(k, list);
  }
  /* 【王手がかかっている局面専用】手番側に、王手を逃れる合法手が1つでもあるかを返す。
      全ての合法手を生成する generateLegalMoves と違い、合法な手が1つ見つかった時点で打ち切る。
      詰みの判定（詰探索の最後の手、打ち歩詰めの判定）に使う。
      調べる順番は、逃れる手が見つかりやすい順に
        1. 玉を動かす手
        2. 盤上の他の駒を動かす手（王手をかけている駒を取る手、合駒を動かす手）
        3. 持ち駒を打つ手（合駒）
      王手を受けている局面で駒を打って逃れられるのは、合駒になるマス
      （玉から8方向に延びる空きマス）だけなので、3はそのマスにだけ打つ。
      そのため、王手がかかっていない局面で呼ぶと正しい結果にならないことに注意。 */
  static hasLegalEvasion(k) {
    const teban = k.teban;
    const work = GenerateMoves.evasionWork;
    // 1. 玉を動かす手
    const king = k.searchGyoku(teban);
    const gs = king.suji;
    const gd = king.dan;
    if (gs >= 1 && gs <= 9 && gd >= 1 && gd <= 9) {
      work.length = 0;
      this.generateOneKomaMoves(work, k, k.ban[gs][gd], new Position(gs, gd));
      for (let i = 0; i < work.length; i++) {
        if (this.isLegalMove(k, work[i], teban)) return true;
      }
    }
    // 2. 盤上の他の駒を動かす手
    for (let suji = 1; suji <= 9; suji++) {
      const column = k.ban[suji];
      for (let dan = 1; dan <= 9; dan++) {
        const koma = column[dan];
        if (!Koma.isSelf(teban, koma) || Koma.getKomashu(koma) === Koma.OU) continue;
        work.length = 0;
        const from = new Position(suji, dan);
        this.generateOneKomaMoves(work, k, koma, from);
        this.generateOneKomaJumps(work, k, koma, from);
        for (let i = 0; i < work.length; i++) {
          if (this.isLegalMove(k, work[i], teban)) return true;
        }
      }
    }
    // 3. 持ち駒を打つ手（合駒）。玉から8方向に延びる空きマスにだけ打つ
    if (gs < 1 || gs > 9 || gd < 1 || gd > 9) return false;
    const hand = teban === SENTE ? k.hand[0] : k.hand[1];
    let hasHand = false;
    for (let komashu = Koma.FU; komashu <= Koma.HI; komashu++) {
      if (hand[komashu] > 0) hasHand = true;
    }
    if (!hasHand) return false;
    const dropFrom = new Position(0, 0);
    for (let direct = 0; direct <= 7; direct++) {
      const dSuji = Koma.diffSuji[direct];
      const dDan = Koma.diffDan[direct];
      let suji = gs + dSuji;
      let dan = gd + dDan;
      while (suji >= 1 && suji <= 9 && dan >= 1 && dan <= 9 && k.ban[suji][dan] === Koma.EMPTY) {
        for (let komashu = Koma.FU; komashu <= Koma.HI; komashu++) {
          if (hand[komashu] === 0) continue;
          // 行き所のない駒、二歩は打てない（generateLegalMovesと同じ条件）
          if (komashu === Koma.FU || komashu === Koma.KYO) {
            if (teban === SENTE && dan === 1) continue;
            if (teban === GOTE && dan === 9) continue;
          }
          if (komashu === Koma.KEI) {
            if (teban === SENTE && dan <= 2) continue;
            if (teban === GOTE && dan >= 8) continue;
          }
          if (komashu === Koma.FU && this.isNifu(k, suji)) continue;
          const te = new Te(teban | komashu, dropFrom, new Position(suji, dan), false, Koma.EMPTY);
          if (komashu === Koma.FU && this.isUtifudume(k, te)) continue;
          if (this.isLegalMove(k, te, teban)) return true;
        }
        suji += dSuji;
        dan += dDan;
      }
    }
    return false;
  }
  // 手を指した後に、teban側の玉に王手がかかっていない（自殺手・王手放置でない）かを返す
  static isLegalMove(k, te, teban) {
    k.move(te);
    const attacked = this.isGyokuAttacked(k, teban);
    k.back(te);
    return !attacked;
  }
  // 【検証用】王手生成の旧実装（素朴な実装）。探索では使わない。
  // 「全合法手を生成してから、指した後に相手玉へ利きがあるかで絞る」ため遅いが、
  // 確実に正しい結果を返すので、高速化した generateCheckMoves の結果と突き合わせて、
  // 王手の漏れや余分な手がないかを確かめるために残している。
  // （打ち歩詰めは合法手の生成時点で除外されているので、ここでは考慮不要）
  static generateCheckMovesNaive(k) {
    const legalTe = this.generateLegalMoves(k);
    const enemy = k.teban === SENTE ? GOTE : SENTE;
    const list = [];
    for (let i = 0; i < legalTe.length; i++) {
      const te = legalTe[i];
      k.move(te);
      const check = this.isGyokuAttacked(k, enemy);
      k.back(te);
      if (check) list.push(te);
    }
    return list;
  }
  /* 手番側が指せる合法手のうち、相手玉に王手をかける手だけを生成する。
      詰探索の攻め方の手や、探索の葉での1手詰めチェックで使う。
      全合法手を作ってから絞るのではなく、相手玉の位置から逆算して
      「王手になりうる手」だけを候補にし、局面を書き換える重い確認（自殺手のチェック）は
      その候補にだけ行う。
        1. 持ち駒を打つ王手：王手になるマスにだけ打つ
        2. 盤上の駒を動かす王手（直接王手）：動かした後の駒が移動先から相手玉に利くかを、
           位置関係だけで判定する（局面は書き換えない）。1マスずつ動く駒は、相手玉から
           遠ければ移動先を作る前に飛ばす
        3. 開き王手：相手玉と自分の飛び駒の間にいる自分の駒（ブロッカー）を、その線から外す手
      結果は generateCheckMovesNaive（検証用の旧実装）と同じ手の集合になる。 */
  static generateCheckMoves(k) {
    const teban = k.teban;
    const enemy = teban === SENTE ? GOTE : SENTE;
    const king = k.searchGyoku(enemy);
    const gs = king.suji;
    const gd = king.dan;
    // 相手玉が盤上にいなければ王手はない
    if (gs < 1 || gs > 9 || gd < 1 || gd > 9) return [];
    const list = [];
    // 3. 開き王手のブロッカーを探す。
    // blockerDir[筋 * 10 + 段] に、相手玉から見たブロッカーの向き（0～7）を入れる。ブロッカーでなければ -1。
    const blockerDir = GenerateMoves.blockerDirWork;
    blockerDir.fill(-1);
    for (let direct = 0; direct <= 7; direct++) {
      const dSuji = Koma.diffSuji[direct];
      const dDan = Koma.diffDan[direct];
      // 相手玉から、その向きの飛び利きが来る側へたどる（isSquareAttackedと同じ向き）
      let suji = gs - dSuji;
      let dan = gd - dDan;
      let firstSuji = 0;
      let firstDan = 0;
      while (suji >= 1 && suji <= 9 && dan >= 1 && dan <= 9) {
        const koma = k.ban[suji][dan];
        if (koma !== Koma.EMPTY) {
          if (firstSuji === 0) {
            // 最初に当たった駒。自分の駒でなければこの向きに開き王手はない
            if (!Koma.isSelf(teban, koma)) break;
            firstSuji = suji;
            firstDan = dan;
          } else {
            // 2番目に当たった駒が、この向きに飛べる自分の駒なら、最初の駒はブロッカー
            if (Koma.isSelf(teban, koma) && Koma.canJump(koma, direct)) {
              blockerDir[firstSuji * 10 + firstDan] = direct;
            }
            break;
          }
        }
        suji -= dSuji;
        dan -= dDan;
      }
    }
    // 2・3. 盤上の駒を動かす王手
    const work = GenerateMoves.checkMoveWork;
    for (let suji = 1; suji <= 9; suji++) {
      const column = k.ban[suji];
      for (let dan = 1; dan <= 9; dan++) {
        const koma = column[dan];
        if (!Koma.isSelf(teban, koma)) continue;
        const komashu = Koma.getKomashu(koma);
        const bDir = blockerDir[suji * 10 + dan];
        if (bDir < 0) {
          // ブロッカーでない駒は直接王手だけを見る。
          // 玉は直接王手をかけられない（相手玉に近づく手は自殺手）
          if (komashu === Koma.OU) continue;
          // 1マスずつ動く駒は、相手玉から遠ければどう動いても直接王手にならないので飛ばす
          if (!GenerateMoves.isSlider(komashu)) {
            const ds = suji - gs;
            const dd = dan - gd;
            if (ds < -2 || ds > 2) continue;
            if (komashu === Koma.KEI) {
              // 桂は2段跳んで、玉から2段先の王手の位置に届くため段±4
              if (dd < -4 || dd > 4) continue;
            } else {
              if (dd < -2 || dd > 2) continue;
            }
          }
        }
        work.length = 0;
        const from = new Position(suji, dan);
        this.generateOneKomaMoves(work, k, koma, from);
        this.generateOneKomaJumps(work, k, koma, from);
        for (let i = 0; i < work.length; i++) {
          const te = work[i];
          const toSuji = te.to.suji;
          const toDan = te.to.dan;
          // 開き王手：ブロッカーが、相手玉からの線の上から外れる
          if (bDir >= 0 && !GenerateMoves.isOnRay(gs, gd, bDir, toSuji, toDan)) {
            list.push(te);
            continue;
          }
          // 直接王手：動かした後の駒（成る手なら成った駒）が、移動先から相手玉に利く
          if (komashu === Koma.OU) continue;
          const moved = te.promote ? koma | Koma.PROMOTE : koma;
          if (this.givesDirectCheck(k, moved, suji, dan, toSuji, toDan, gs, gd)) {
            list.push(te);
          }
        }
      }
    }
    // 1. 持ち駒を打つ王手
    const hand = teban === SENTE ? k.hand[0] : k.hand[1];
    // 駒を打つ手の移動元。全ての打つ手で共有する（書き換えは行わない）
    const dropFrom = new Position(0, 0);
    for (let komashu = Koma.FU; komashu <= Koma.HI; komashu++) {
      if (hand[komashu] === 0) continue;
      const koma = teban | komashu;
      if (GenerateMoves.isSlider(komashu)) {
        // 香・角・飛：相手玉から飛び利きが来る側へ、空きマスが続く間すべて王手になる（玉の隣も含む）
        for (let direct = 0; direct <= 7; direct++) {
          if (!Koma.canJump(koma, direct)) continue;
          const dSuji = Koma.diffSuji[direct];
          const dDan = Koma.diffDan[direct];
          let suji = gs - dSuji;
          let dan = gd - dDan;
          while (
            suji >= 1 &&
            suji <= 9 &&
            dan >= 1 &&
            dan <= 9 &&
            k.ban[suji][dan] === Koma.EMPTY
          ) {
            this.addCheckDrop(k, list, koma, dropFrom, suji, dan);
            suji -= dSuji;
            dan -= dDan;
          }
        }
      } else {
        // 歩・桂・銀・金：相手玉に1マスの利き（桂は桂馬飛び）が届くマスだけが王手になる
        for (let direct = 0; direct <= 11; direct++) {
          if (!Koma.canMove(koma, direct)) continue;
          const suji = gs - Koma.diffSuji[direct];
          const dan = gd - Koma.diffDan[direct];
          if (suji < 1 || suji > 9 || dan < 1 || dan > 9) continue;
          if (k.ban[suji][dan] !== Koma.EMPTY) continue;
          this.addCheckDrop(k, list, koma, dropFrom, suji, dan);
        }
      }
    }
    // 4. 候補にだけ、自殺手や王手放置の確認（局面を書き換える重い確認）を行う
    return this.removeSelfMate(k, list);
  }
  // 飛び利きを持つ駒種（香・角・飛・馬・竜）か。竜・馬は1マスの動きもあるが、
  // 距離による絞り込みでは飛び駒として扱えば漏れない
  static isSlider(komashu) {
    return (
      komashu === Koma.KYO ||
      komashu === Koma.KAK ||
      komashu === Koma.HI ||
      komashu === Koma.UMA ||
      komashu === Koma.RYU
    );
  }
  static offsetToDirect(index) {
    if (GenerateMoves.offsetToDirectTable === null) {
      const table = new Array(25).fill(-1);
      for (let direct = 0; direct <= 11; direct++) {
        table[(Koma.diffDan[direct] + 2) * 5 + (Koma.diffSuji[direct] + 2)] = direct;
      }
      GenerateMoves.offsetToDirectTable = table;
    }
    return GenerateMoves.offsetToDirectTable[index];
  }
  /* (fromSuji, fromDan) から (toSuji, toDan) に動いた駒 moved（成った場合は成った後の駒）が、
      移動先から (gs, gd) の相手玉に利くか（直接王手になるか）を、局面を書き換えずに判定する。
      飛び利きの途中のマスは盤面で空きを確認するが、移動元のマスは空いているものとして扱う。 */
  static givesDirectCheck(k, moved, fromSuji, fromDan, toSuji, toDan, gs, gd) {
    const ds = gs - toSuji;
    const dd = gd - toDan;
    // 玉の隣のマス、または桂馬飛びの位置関係
    if (ds >= -2 && ds <= 2 && dd >= -2 && dd <= 2) {
      const direct = GenerateMoves.offsetToDirect((dd + 2) * 5 + (ds + 2));
      if (direct >= 0) {
        if (Koma.canMove(moved, direct)) return true;
        return direct <= 7 && Koma.canJump(moved, direct);
      }
    }
    // 同じ筋・段・斜めの線上で2マス以上離れている場合は、飛び利き
    const absS = ds < 0 ? -ds : ds;
    const absD = dd < 0 ? -dd : dd;
    if (!(ds === 0 || dd === 0 || absS === absD)) return false;
    const stepS = ds > 0 ? 1 : ds < 0 ? -1 : 0;
    const stepD = dd > 0 ? 1 : dd < 0 ? -1 : 0;
    const direct = GenerateMoves.offsetToDirect((stepD + 2) * 5 + (stepS + 2));
    if (!Koma.canJump(moved, direct)) return false;
    // 移動先と玉の間のマスが全て空いているか（移動元のマスは空きとみなす）
    let suji = toSuji + stepS;
    let dan = toDan + stepD;
    while (suji !== gs || dan !== gd) {
      if (k.ban[suji][dan] !== Koma.EMPTY && !(suji === fromSuji && dan === fromDan)) return false;
      suji += stepS;
      dan += stepD;
    }
    return true;
  }
  // (suji, dan) が、相手玉 (gs, gd) から向き direct の飛び利きが来る側への半直線上にあるか。
  // 開き王手の判定で、ブロッカーの移動先が線の上に残る（利きを塞いだまま）かどうかを見るのに使う。
  static isOnRay(gs, gd, direct, suji, dan) {
    const dSuji = Koma.diffSuji[direct];
    const dDan = Koma.diffDan[direct];
    // 玉から見た位置が、(-dSuji, -dDan) の正の倍数になっているか
    const ts = gs - suji;
    const td = gd - dan;
    const m = dSuji !== 0 ? ts / dSuji : td / dDan;
    return m > 0 && ts === m * dSuji && td === m * dDan;
  }
  // 王手になるマスへ持ち駒を打つ手を、打てる場合だけlistに加える。
  // 行き所のない駒、二歩、打ち歩詰めは除外する（generateLegalMovesと同じ条件）。
  static addCheckDrop(k, list, koma, dropFrom, suji, dan) {
    const komashu = Koma.getKomashu(koma);
    const teban = k.teban;
    if (komashu === Koma.FU || komashu === Koma.KYO) {
      if (teban === SENTE && dan === 1) return;
      if (teban === GOTE && dan === 9) return;
    }
    if (komashu === Koma.KEI) {
      if (teban === SENTE && dan <= 2) return;
      if (teban === GOTE && dan >= 8) return;
    }
    if (komashu === Koma.FU && this.isNifu(k, suji)) return;
    const te = new Te(koma, dropFrom, new Position(suji, dan), false, Koma.EMPTY);
    if (komashu === Koma.FU && this.isUtifudume(k, te)) return;
    list.push(te);
  }
  // 盤上の特定の駒一つ分についての手を生成する
  // capturesOnlyがtrueの場合は、駒を取る手だけを生成する
  static generateOneKomaMoves(list, k, koma, from, capturesOnly = false) {
    for (let direct = 0; direct <= 11; direct++) {
      if (Koma.canMove(koma, direct)) {
        // 移動先の筋と段。Positionは手を生成する時だけ作る
        const suji = from.suji + Koma.diffSuji[direct];
        const dan = from.dan + Koma.diffDan[direct];
        // 移動先は盤内か
        if (suji >= 1 && suji <= 9 && dan >= 1 && dan <= 9) {
          const target = k.ban[suji][dan];
          // 自分の駒でふさがってないか
          if (Koma.isSelf(k.teban, target)) continue;
          // 駒を取る手だけが必要な場合、空きマスへの移動は不要
          if (capturesOnly && target === Koma.EMPTY) continue;
          // 駒を動かせる。成、不成を考慮しつつ手に追加。
          this.addTe(k, list, k.teban, koma, from, new Position(suji, dan));
        }
      }
    }
  }
  // 盤上の特定の駒一つ分の動き、飛び駒用
  // capturesOnlyがtrueの場合は、駒を取る手だけを生成する
  static generateOneKomaJumps(list, k, koma, from, capturesOnly = false) {
    for (let direct = 0; direct <= 7; direct++) {
      if (Koma.canJump(koma, direct)) {
        const diffSuji = Koma.diffSuji[direct];
        const diffDan = Koma.diffDan[direct];
        // 飛び方向に一マスずつ動かしていく。
        // 毎回元の位置から数え直さず、前回のマスから一歩進める。
        let suji = from.suji + diffSuji;
        let dan = from.dan + diffDan;
        for (let i = 1; i < 9; i++) {
          // 盤の範囲を超えていればbreak
          if (suji < 1 || suji > 9 || dan < 1 || dan > 9) break;
          const target = k.ban[suji][dan];
          // 自分の駒でふさがっている場合もbreak
          if (Koma.isSelf(k.teban, target)) break;
          // 相手の駒がある場合、１歩目ならbreak、２歩目以降なら手を生成した上でbreak
          if (Koma.isEnemy(k.teban, target)) {
            if (i !== 1) {
              this.addTe(k, list, k.teban, koma, from, new Position(suji, dan));
            }
            break;
          }
          // 盤内かつ空きだった。
          // １歩目の場合はOneKomaMovesと被るので生成しない。
          // 駒を取る手だけが必要な場合も空きマスへの移動は生成しない。
          // それ以外（２歩目以降）は手を生成する。
          if (i !== 1 && !capturesOnly) {
            this.addTe(k, list, k.teban, koma, from, new Position(suji, dan));
          }
          // 次の一歩へ
          suji += diffSuji;
          dan += diffDan;
        }
      }
    }
  }
  // 二歩チェック
  static isNifu(k, suji) {
    const fu = k.teban | Koma.FU;
    const column = k.ban[suji];
    for (let dan = 1; dan <= 9; dan++) {
      if (column[dan] === fu) return true;
    }
    return false;
  }
}
// hasLegalEvasionの作業用。呼び出しのたびに配列を作らないよう使い回す。
// （打ち歩詰めの判定から hasLegalEvasion が入れ子で呼ばれることがあるが、
//   それは3（打つ手）の段階で、この配列はもう使っていないので問題ない）
GenerateMoves.evasionWork = [];
// generateCheckMovesの作業用。呼び出しのたびに配列を作らないよう使い回す
GenerateMoves.blockerDirWork = new Array(100).fill(-1);
GenerateMoves.checkMoveWork = [];
// 玉と移動先の位置の差（段の差+2）*5 +（筋の差+2）から、
// 「移動先にいる駒がその向きに動くと玉のマスに届く」方向（0～11）を引く表。該当しなければ -1。
// トランスパイル後のファイルではKomaクラスがこのクラスより後に定義されるため、
// クラス定義の時点では作らず、最初に使うときに作る。
GenerateMoves.offsetToDirectTable = null;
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
class Joseki {
  /* USI形式の手を「指し手の骨組み」に変換する。
      駒の種類や取る駒は局面によるので、ここでは決めない。
      書式が正しくなければ null を返す。 */
  static parseUsi(usi) {
    const toSuji = parseInt(usi.charAt(2));
    const toDan = usi.charCodeAt(3) - 'a'.charCodeAt(0) + 1;
    if (Number.isNaN(toSuji) || toSuji < 1 || toSuji > 9 || toDan < 1 || toDan > 9) return null;
    const to = new Position(toSuji, toDan);
    // 打つ手（例："P*5e"）
    if (usi.charAt(1) === '*') {
      const drop = Joseki.USI_DROP[usi.charAt(0)];
      if (drop === undefined) return null;
      return { from: new Position(0, 0), to: to, promote: false, drop: drop };
    }
    // 盤上の駒を動かす手（例："7g7f"、"8h2b+"）
    const fromSuji = parseInt(usi.charAt(0));
    const fromDan = usi.charCodeAt(1) - 'a'.charCodeAt(0) + 1;
    if (Number.isNaN(fromSuji) || fromSuji < 1 || fromSuji > 9 || fromDan < 1 || fromDan > 9)
      return null;
    const from = new Position(fromSuji, fromDan);
    return { from: from, to: to, promote: usi.charAt(4) === '+', drop: 0 };
  }
  // 指定した手番の駒が、すべて初期配置のままかどうか
  // （計画は初期配置から組み始める前提なので、途中局面からは使わない）
  static isOwnSideInitial(k, teban) {
    // 先手から見た初期配置（筋, 段, 駒種）
    const initial = [
      [9, 9, Koma.KYO],
      [8, 9, Koma.KEI],
      [7, 9, Koma.GIN],
      [6, 9, Koma.KIN],
      [5, 9, Koma.OU],
      [4, 9, Koma.KIN],
      [3, 9, Koma.GIN],
      [2, 9, Koma.KEI],
      [1, 9, Koma.KYO],
      [8, 8, Koma.KAK],
      [2, 8, Koma.HI],
    ];
    for (let suji = 1; suji <= 9; suji++) initial.push([suji, 7, Koma.FU]);
    for (let i = 0; i < initial.length; i++) {
      const suji = teban === SENTE ? initial[i][0] : 10 - initial[i][0];
      const dan = teban === SENTE ? initial[i][1] : 10 - initial[i][1];
      if (k.getKoma(suji, dan) !== (teban | initial[i][2])) return false;
    }
    // 持駒があれば、すでに駒の取り合いが起きている
    const hand = k.hand[teban === SENTE ? 0 : 1];
    for (let koma = Koma.FU; koma <= Koma.HI; koma++) {
      if (hand[koma] !== 0) return false;
    }
    return true;
  }
  // 指定した手番用の戦法から1つをランダムに選ぶ。その手番用の戦法がなければ null
  // （後手は相手の初手を見て選ぶ形に今後する）
  static selectPlan(teban) {
    const side = teban === SENTE ? 'sente' : 'gote';
    const list = Joseki.PLANS.filter((p) => p.side === side);
    if (list.length === 0) return null;
    return list[Math.floor(Math.random() * list.length)];
  }
}
// 戦法の一覧
Joseki.PLANS = [
  {
    id: 'yagura',
    name: '矢倉',
    side: 'sente',
    plan: [
      '7g7f',
      {
        branch: [
          {
            if: [{ sq: '3d', piece: 'p' }],
            moves: [
              '6g6f',
              '7i7h',
              '7h7g', // ７七銀
            ],
          },
          {
            if: [],
            moves: [
              '7i7h',
              '7h7g',
              '6g6f', // ６六歩
            ],
          },
        ],
      },
      // 合流
      '4i5h',
      '5h6g',
      '9g9f',
      '6i7h',
      '2g2f',
      '8h7i',
      '5i6i',
      '5g5f',
      '7i4f',
      '6i7i',
      '2f2e',
      '3i3h',
      '3h2g',
      '2g2f', // ２六銀
    ],
  },
];
// USI形式の駒の文字（打つ手で使う）から駒種への対応
Joseki.USI_DROP = {
  P: 1,
  L: 2,
  N: 3,
  S: 4,
  G: 5,
  B: 6,
  R: 7,
};
/* 計画を先頭から順にたどるためのカーソル。
  計画を「区間」（分岐から次の分岐までの、手が並んだ部分）ごとに取り出す。
  分岐に来たら、実際の局面の盤を見て枝を選び、その枝の中へ進む。
  枝の手順が尽きたら、分岐の後ろ（合流先）に戻って続ける。

  取り出した手は、自分の手だけを指していく仮の盤（work）の上で再生して、
  各手で動かす駒の種類を確定させる（照合のときに「その場所に期待した駒があるか」を
  確かめるため。これがないと、例えば銀が動いた後のマスに玉が来たとき、
  銀の手のつもりが玉の手と一致してしまう）。 */
class PlanCursor {
  constructor(plan, k, teban) {
    this.plan = plan;
    this.teban = teban;
    // たどっている途中の手順と、その中の次の位置。末尾が今いる手順（枝の中なら枝の手順）
    this.stack = [];
    // 分岐の条件に当てはまる枝がなかったか
    this.noBranchMatched = false;
    this.work = k.clone();
    this.stack.push({ items: plan.plan, index: 0 });
  }
  /* 次の区間の手を取り出す。計画の終わりに来たら null を返す。
      実際の局面 k は、区間の先頭に分岐があったときの条件判定に使う。
      （分岐の直後に分岐がある場合などは、手が0個の区間を返すことがある） */
  nextSegment(k) {
    const result = [];
    while (this.stack.length > 0) {
      const top = this.stack[this.stack.length - 1];
      // この手順を最後までたどったら、1つ外側（合流先）に戻る
      if (top.index >= top.items.length) {
        this.stack.pop();
        continue;
      }
      const item = top.items[top.index];
      if (typeof item === 'string') {
        top.index++;
        const te = this.replay(item);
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
      const chosen = item.branch.find((b) =>
        b.if.every((c) => PlanCursor.matches(k, c.sq, c.piece))
      );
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
  replay(usi) {
    const p = Joseki.parseUsi(usi);
    if (p === null) {
      console.log(`（定跡データの書式エラー：${this.plan.name} の "${usi}"）`);
      return null;
    }
    let koma;
    if (p.drop !== 0) {
      koma = this.teban | p.drop;
    } else {
      koma = this.work.getKomaData(p.from);
      if (!Koma.isSelf(this.teban, koma)) {
        console.log(
          `（定跡データの再生エラー：${this.plan.name} の "${usi}" の移動元に自分の駒がない）`
        );
        return null;
      }
    }
    const te = new Te(koma, p.from, p.to, p.promote, this.work.getKomaData(p.to));
    this.work.move(te);
    return te;
  }
  // 盤のマス sq（USI形式）に、駒 piece（SFENの文字）がいるか
  static matches(k, sq, piece) {
    const suji = parseInt(sq.charAt(0));
    const dan = sq.charCodeAt(1) - 'a'.charCodeAt(0) + 1;
    const promoted = piece.charAt(0) === '+';
    const c = promoted ? piece.charAt(1) : piece.charAt(0);
    const base = PlanCursor.SFEN_KOMA[c.toUpperCase()];
    if (base === undefined) return false;
    const side = c === c.toUpperCase() ? SENTE : GOTE;
    const koma = side | base | (promoted ? Koma.PROMOTE : 0);
    return k.getKoma(suji, dan) === koma;
  }
}
// SFENの駒の文字（大文字が先手、小文字が後手、成駒は先頭に'+'）を駒の値に変換する
PlanCursor.SFEN_KOMA = {
  P: 1,
  L: 2,
  N: 3,
  S: 4,
  G: 5,
  B: 6,
  R: 7,
  K: 8,
};
/* 駒に関する処理を担う静的クラス
 参考書籍ではKomaとKomaMovesを分けていたが、
 本実装では駒に関するものは全てこのクラスに集約する */
class Koma {
  static isSente(koma) {
    return (koma & SENTE) !== 0;
  }
  static isGote(koma) {
    return (koma & GOTE) !== 0;
  }
  static isSelf(teban, koma) {
    return teban === SENTE ? this.isSente(koma) : this.isGote(koma);
  }
  static isEnemy(teban, koma) {
    return teban === SENTE ? this.isGote(koma) : this.isSente(koma);
  }
  static getKomashu(koma) {
    return koma & 0x0f;
  }
  static canPromote(koma) {
    return this._PROMOTABLE.has(koma);
  }
  static canMove(koma, move) {
    // 駒種が不正なら即リターン
    const komasyu = this.getKomashu(koma);
    if (komasyu === 0 || komasyu === 13) return false;
    // 先手後手どちらの駒でもなければ即リターン
    const teban = koma & 0x30;
    if (teban === 0 || teban === 0x30) return false;
    // 後手の駒の場合は先手側に向きを揃える
    if (teban === GOTE) {
      if (move <= 7) move = 7 - move;
      if (move >= 8) move = 19 - move;
    }
    return this.moveData[komasyu][move];
  }
  // 駒の文字列化…盤面用（後手の頭に'v'が付くなど）
  static toBanString(koma) {
    if (koma === Koma.EMPTY) return '   ';
    // 先手の駒には頭に半角スペース、後手には'v'を追加
    const prefix = (koma & SENTE) !== 0 ? ' ' : 'v';
    return prefix + this.toString(koma);
  }
  // 駒の文字列化…持駒、手用
  static toString(koma) {
    return this.komaString[Koma.getKomashu(koma)];
  }
  // 香、角、飛、馬、竜など、一度に複数マスを移動できるかを判定する
  static canJump(koma, jump) {
    // 駒種が香、角、飛、馬、竜でなければ即リターン
    const komasyu = this.getKomashu(koma);
    if (!(komasyu === 2 || komasyu === 6 || komasyu === 7 || komasyu === 14 || komasyu === 15))
      return false;
    // 先手後手どちらの駒でもなければ即リターン
    const teban = koma & 0x30;
    if (teban === 0 || teban === 0x30) return false;
    // 後手の駒の場合は先手側に向きを揃える
    if (teban === GOTE) jump = 7 - jump;
    return this.jumpData[komasyu][jump];
  }
}
// 駒の基本形
Koma.EMPTY = 0;
Koma.PROMOTE = 8; //成りフラグ
Koma.FU = 1;
Koma.KYO = 2;
Koma.KEI = 3;
Koma.GIN = 4;
Koma.KIN = 5;
Koma.KAK = 6;
Koma.HI = 7;
Koma.OU = 8;
// 成り駒
Koma.TO = Koma.FU + Koma.PROMOTE;
Koma.NY = Koma.KYO + Koma.PROMOTE;
Koma.NK = Koma.KEI + Koma.PROMOTE;
Koma.NG = Koma.GIN + Koma.PROMOTE;
Koma.UMA = Koma.KAK + Koma.PROMOTE;
Koma.RYU = Koma.HI + Koma.PROMOTE;
// 先手の駒
Koma.SFU = SENTE + Koma.FU;
Koma.SKY = SENTE + Koma.KYO;
Koma.SKE = SENTE + Koma.KEI;
Koma.SGI = SENTE + Koma.GIN;
Koma.SKI = SENTE + Koma.KIN;
Koma.SKA = SENTE + Koma.KAK;
Koma.SHI = SENTE + Koma.HI;
Koma.SOU = SENTE + Koma.OU;
Koma.STO = SENTE + Koma.TO;
Koma.SNY = SENTE + Koma.NY;
Koma.SNK = SENTE + Koma.NK;
Koma.SNG = SENTE + Koma.NG;
Koma.SUM = SENTE + Koma.UMA;
Koma.SRY = SENTE + Koma.RYU;
// 後手の駒
Koma.GFU = GOTE + Koma.FU;
Koma.GKY = GOTE + Koma.KYO;
Koma.GKE = GOTE + Koma.KEI;
Koma.GGI = GOTE + Koma.GIN;
Koma.GKI = GOTE + Koma.KIN;
Koma.GKA = GOTE + Koma.KAK;
Koma.GHI = GOTE + Koma.HI;
Koma.GOU = GOTE + Koma.OU;
Koma.GTO = GOTE + Koma.TO;
Koma.GNY = GOTE + Koma.NY;
Koma.GNK = GOTE + Koma.NK;
Koma.GNG = GOTE + Koma.NG;
Koma.GUM = GOTE + Koma.UMA;
Koma.GRY = GOTE + Koma.RYU;
// 盤外の壁
Koma.WALL = 0x40;
/*　成り判定用のSetをcanPromoteメソッド呼び出しの度に生成するのは
不要な負荷が起こるので、クラス内で事前に一度だけ作っておく */
Koma._PROMOTABLE = new Set([
  Koma.SFU,
  Koma.SKY,
  Koma.SKE,
  Koma.SGI,
  Koma.SKA,
  Koma.SHI,
  Koma.GFU,
  Koma.GKY,
  Koma.GKE,
  Koma.GGI,
  Koma.GKA,
  Koma.GHI,
]);
// ここよりKomaMoves（駒の動き）についての実装
// 通常の８方向の定義(盤面上の動き)
//
//  0  1  2
//     ↑
//  3 ←駒→ 4
//     ↓
//  5  6  7
//
// 桂馬飛びの方向の定義(盤面上の動き)
//
//   8    9
//
//     桂
//
//   10   11
Koma.diffDan = [-1, -1, -1, 0, 0, 1, 1, 1, -2, -2, 2, 2];
Koma.diffSuji = [1, 0, -1, 1, -1, 1, 0, -1, 1, -1, 1, -1];
// 駒の文字列化用テーブル
Koma.komaString = [
  '  ',
  '歩',
  '香',
  '桂',
  '銀',
  '金',
  '角',
  '飛',
  '王',
  'と',
  '杏',
  '圭',
  '全',
  '',
  '馬',
  '竜',
];
/* 駒が移動可能かどうかのデータ配列
 インデックスは駒種、移動の順の二次元テーブルであり、
 先手向きのみ用意している */
Koma.moveData = [
  // EMPTY（インデックス揃え）
  [],
  // 歩
  [false, true, false, false, false, false, false, false, false, false, false, false],
  // 香
  [false, true, false, false, false, false, false, false, false, false, false, false],
  // 桂
  [false, false, false, false, false, false, false, false, true, true, false, false],
  // 銀
  [true, true, true, false, false, true, false, true, false, false, false, false],
  // 金
  [true, true, true, true, true, false, true, false, false, false, false, false],
  // 角
  [true, false, true, false, false, true, false, true, false, false, false, false],
  // 飛
  [false, true, false, true, true, false, true, false, false, false, false, false],
  // 王
  [true, true, true, true, true, true, true, true, false, false, false, false],
  // と金
  [true, true, true, true, true, false, true, false, false, false, false, false],
  // 成香
  [true, true, true, true, true, false, true, false, false, false, false, false],
  // 成桂
  [true, true, true, true, true, false, true, false, false, false, false, false],
  // 成銀
  [true, true, true, true, true, false, true, false, false, false, false, false],
  // 成金は存在しない（インデックス揃え）
  [],
  // 馬
  [true, true, true, true, true, true, true, true, false, false, false, false],
  // 竜
  [true, true, true, true, true, true, true, true, false, false, false, false],
];
Koma.jumpData = [
  // EMPTY、歩（インデックス揃え）
  [],
  [],
  // 香
  [false, true, false, false, false, false, false, false],
  // 桂、銀、金（インデックス揃え）
  [],
  [],
  [],
  // 角
  [true, false, true, false, false, true, false, true],
  // 飛
  [false, true, false, true, true, false, true, false],
  // 王、と金、成香、成桂、成銀、成金（欠番）（インデックス揃え）
  [],
  [],
  [],
  [],
  [],
  [],
  // 馬
  [true, false, true, false, false, true, false, true],
  //　竜
  [false, true, false, true, true, false, true, false],
];
class Kyokumen {
  constructor() {
    this.teban = SENTE;
    // 玉の位置をプロパティとして保持する。初期値は絶対に利きの届かない盤外。
    this.kingS = new Position(-2, -2);
    this.kingG = new Position(-2, -2);
    // 局面ハッシュ（盤上の駒と持駒の分。手番は含まず、keyHi/keyLoで加味する）。
    // 64bitを32bitずつに分けて保持する。putKomaやmove/backで差分更新される。
    // 盤面や持駒を直接書き換えた場合は、initHashで再計算すること。
    this.hashHi = 0;
    this.hashLo = 0;
    // 対局開始から指された手数（初期局面は0。次に指す手は tesu + 1 手目）。
    // moveで1増え、backで1減る。局面ハッシュには含めない。
    // 途中局面から対局を始める場合は、その局面までの手数をここに設定すること。
    this.tesu = 0;
    this.ban = Array(11);
    for (let i = 0; i < 11; i++) {
      this.ban[i] = new Array(11).fill(0);
    }
    this.hand = Array(2);
    // インデックス1から順に歩、香、桂・・・飛を意味し、その枚数が格納される
    // インデックス0（EMPTY）は欠番であり、未使用
    this.hand[0] = Array(8).fill(0); //先手の持駒
    this.hand[1] = Array(8).fill(0); //後手の持駒
  }
  clone() {
    const k = new Kyokumen();
    for (let suji = 0; suji < 11; suji++) {
      for (let dan = 0; dan < 11; dan++) {
        k.ban[suji][dan] = this.ban[suji][dan];
      }
    }
    k.hand[0] = this.hand[0].slice(0);
    k.hand[1] = this.hand[1].slice(0);
    k.teban = this.teban;
    k.hashHi = this.hashHi;
    k.hashLo = this.hashLo;
    k.tesu = this.tesu;
    return k;
  }
  // 盤上の駒と持駒から、局面ハッシュを一から計算し直す。
  // 初期配置の設定後や棋譜の読み込み後など、盤面や持駒を直接書き換えた場合に呼ぶ。
  initHash() {
    let hi = 0;
    let lo = 0;
    for (let suji = 1; suji <= 9; suji++) {
      for (let dan = 1; dan <= 9; dan++) {
        const koma = this.ban[suji][dan];
        if (koma === Koma.EMPTY) continue;
        const idx = koma * Zobrist.SQUARES + (suji - 1) * 9 + (dan - 1);
        hi ^= Zobrist.boardHi[idx];
        lo ^= Zobrist.boardLo[idx];
      }
    }
    for (let side = 0; side < 2; side++) {
      for (let koma = Koma.FU; koma <= Koma.HI; koma++) {
        const idx = (side * 8 + koma) * Zobrist.HAND_MAX + this.hand[side][koma];
        hi ^= Zobrist.handHi[idx];
        lo ^= Zobrist.handLo[idx];
      }
    }
    this.hashHi = hi;
    this.hashLo = lo;
  }
  // 手番を加味した局面のキー（上位32bit）。置換表や千日手判定ではこちらを使う。
  // 手番は外部から直接書き換えられるため、ここで加味する。
  keyHi() {
    return this.teban === GOTE ? this.hashHi ^ Zobrist.tebanHi : this.hashHi;
  }
  // 手番を加味した局面のキー（下位32bit）
  keyLo() {
    return this.teban === GOTE ? this.hashLo ^ Zobrist.tebanLo : this.hashLo;
  }
  equals(k) {
    // 手番の比較
    if (k.teban !== this.teban) return false;
    // 盤面の比較
    for (let suji = 1; suji <= 9; suji++) {
      for (let dan = 1; dan <= 9; dan++) {
        if (k.ban[suji][dan] !== this.ban[suji][dan]) return false;
      }
    }
    // 持駒の比較
    for (let i = 1; i <= 7; i++) {
      if (k.hand[0][i] !== this.hand[0][i]) return false;
      if (k.hand[1][i] !== this.hand[1][i]) return false;
    }
    // 全て一致していた
    return true;
  }
  // 盤上の特定地点の駒情報の取得
  getKomaData(p) {
    return this.getKoma(p.suji, p.dan);
  }
  // 盤上の特定地点の駒情報の取得（筋と段を数値で渡す版。Positionの生成が不要）
  getKoma(suji, dan) {
    if (suji < 1 || suji > 9 || dan < 1 || dan > 9) return Koma.WALL;
    return this.ban[suji][dan];
  }
  // 指定位置に駒を置く（局面ハッシュも差分更新する）
  putKoma(p, koma) {
    const sq = (p.suji - 1) * 9 + (p.dan - 1);
    const old = this.ban[p.suji][p.dan];
    if (old !== Koma.EMPTY) {
      this.hashHi ^= Zobrist.boardHi[old * Zobrist.SQUARES + sq];
      this.hashLo ^= Zobrist.boardLo[old * Zobrist.SQUARES + sq];
    }
    if (koma !== Koma.EMPTY) {
      this.hashHi ^= Zobrist.boardHi[koma * Zobrist.SQUARES + sq];
      this.hashLo ^= Zobrist.boardLo[koma * Zobrist.SQUARES + sq];
    }
    this.ban[p.suji][p.dan] = koma;
  }
  // 持駒の枚数をdelta枚増減する（局面ハッシュも差分更新する）。
  // sideは0が先手、1が後手。
  changeHand(side, koma, delta) {
    const old = this.hand[side][koma];
    const now = old + delta;
    this.hand[side][koma] = now;
    // 駒種0（王など、本来は持駒にならないもの）はハッシュに含めない
    if (koma >= Koma.FU && koma <= Koma.HI) {
      const base = (side * 8 + koma) * Zobrist.HAND_MAX;
      this.hashHi ^= Zobrist.handHi[base + old] ^ Zobrist.handHi[base + now];
      this.hashLo ^= Zobrist.handLo[base + old] ^ Zobrist.handLo[base + now];
    }
  }
  // 与えられた手で一手すすめてみる
  // 自身の駒を取るような手は渡されないことが保証されている
  //（このメソッド内ではその判定はしない）
  move(te) {
    // 駒を取る手であればその駒を持駒にする
    if (te.capture !== Koma.EMPTY) {
      const koma = te.capture & 0x07; // 成フラグや先手後手フラグをクリア
      if (Koma.isSente(te.capture)) {
        this.changeHand(1, koma, 1);
      } else {
        this.changeHand(0, koma, 1);
      }
    }
    // 持駒を打つ手だった場合はその持駒を減らす
    if (te.from.suji === 0) {
      const koma = te.koma & 0x07;
      if (Koma.isSente(te.koma)) {
        this.changeHand(0, koma, -1);
      } else {
        this.changeHand(1, koma, -1);
      }
    } else {
      //盤上の駒だった場合は元の位置をEMPTYに
      this.putKoma(te.from, Koma.EMPTY);
    }
    // 駒を移動先に進める
    const koma = te.promote ? te.koma | Koma.PROMOTE : te.koma;
    this.putKoma(te.to, koma);
    // 玉の位置を更新
    if (te.koma === Koma.SOU) {
      this.kingS = te.to;
    } else if (te.koma === Koma.GOU) {
      this.kingG = te.to;
    }
    this.tesu++;
  }
  // 手を一手巻き戻す（moveの逆）
  back(te) {
    // 取った駒を元に戻す（取ってないならEMPTYに戻す）
    this.putKoma(te.to, te.capture);
    // 取った駒があった場合、戻した持駒を減らす
    if (te.capture !== Koma.EMPTY) {
      const koma = te.capture & 0x07;
      // 持駒を減らす
      if (Koma.isSente(te.capture)) {
        this.changeHand(1, koma, -1);
      } else {
        this.changeHand(0, koma, -1);
      }
    }
    // 打ち駒だった場合、持駒に戻す
    if (te.from.suji === 0) {
      const koma = te.koma & 0x07;
      if (Koma.isSente(te.koma)) {
        this.changeHand(0, koma, 1);
      } else {
        this.changeHand(1, koma, 1);
      }
      // 打駒でなかった場合、元の位置に戻す
    } else {
      this.putKoma(te.from, te.koma);
    }
    // 玉であった場合は玉の位置情報を戻す
    if (te.koma === Koma.SOU) {
      this.kingS = te.from;
    } else if (te.koma === Koma.GOU) {
      this.kingG = te.from;
    }
    this.tesu--;
  }
  // 玉の位置を再探索し設定
  researchGyoku() {
    this.kingS.change(-2, -2);
    this.kingG.change(-2, -2);
    for (let suji = 1; suji <= 9; suji++) {
      for (let dan = 1; dan <= 9; dan++) {
        if (this.ban[suji][dan] === Koma.SOU) {
          this.kingS.change(suji, dan);
        } else if (this.ban[suji][dan] === Koma.GOU) {
          this.kingG.change(suji, dan);
        }
      }
    }
  }
  // 玉位置を取得
  searchGyoku(teban) {
    return teban === SENTE ? this.kingS : this.kingG;
  }
  // 棋譜（文字列の配列へ変換済）を受け取り局面に反映させる
  readCsaKifu(csaKifu) {
    // 駒箱に入っている残り駒
    const restKoma = Array(8).fill(0);
    // 最初は玉以外全部、駒箱に入ってる
    restKoma[Koma.FU] = 18;
    restKoma[Koma.KYO] = 4;
    restKoma[Koma.KEI] = 4;
    restKoma[Koma.GIN] = 4;
    restKoma[Koma.KIN] = 4;
    restKoma[Koma.KAK] = 2;
    restKoma[Koma.HI] = 2;
    // 盤面を初期化
    for (let suji = 1; suji <= 9; suji++) {
      for (let dan = 1; dan <= 9; dan++) {
        this.ban[suji][dan] = Koma.EMPTY;
      }
    }
    // 棋譜読み込みと解析
    // 棋譜構造についてはCSA棋譜形式のプロトコル熟読のこと
    // 現時点では開始局面の生成にのみ対応している
    for (let i = 0; i < csaKifu.length; i++) {
      const line = csaKifu[i];
      // 'PI'は初期配置。ただし駒落ちは非対応
      if (line.startsWith('PI')) {
        // 将棋盤を[suji][dan]のテーブルに直すと反時計回りに90度回した形となる
        // 配列の先頭と末尾は0段目、10段目（つまり盤外）となるので常に0
        this.ban[1] = [0, Koma.GKY, 0, Koma.GFU, 0, 0, 0, Koma.SFU, 0, Koma.SKY, 0];
        this.ban[2] = [0, Koma.GKE, Koma.GKA, Koma.GFU, 0, 0, 0, Koma.SFU, Koma.SHI, Koma.SKE, 0];
        this.ban[3] = [0, Koma.GGI, 0, Koma.GFU, 0, 0, 0, Koma.SFU, 0, Koma.SGI, 0];
        this.ban[4] = [0, Koma.GKI, 0, Koma.GFU, 0, 0, 0, Koma.SFU, 0, Koma.SKI, 0];
        this.ban[5] = [0, Koma.GOU, 0, Koma.GFU, 0, 0, 0, Koma.SFU, 0, Koma.SOU, 0];
        this.ban[6] = [0, Koma.GKI, 0, Koma.GFU, 0, 0, 0, Koma.SFU, 0, Koma.SKI, 0];
        this.ban[7] = [0, Koma.GGI, 0, Koma.GFU, 0, 0, 0, Koma.SFU, 0, Koma.SGI, 0];
        this.ban[8] = [0, Koma.GKE, Koma.GHI, Koma.GFU, 0, 0, 0, Koma.SFU, Koma.SKA, Koma.SKE, 0];
        this.ban[9] = [0, Koma.GKY, 0, Koma.GFU, 0, 0, 0, Koma.SFU, 0, Koma.SKY, 0];
        // 一応、駒箱も空にしておく
        for (let koma = Koma.FU; koma <= Koma.HI; koma++) {
          restKoma[koma] = 0;
        }
        continue;
      }
      // 余った持駒を一括で一方の持駒とする'P+00AL','P-00AL'、
      // また、駒別単独表現にも対応する
      if (line.startsWith('P+') || line.startsWith('P-')) {
        let flag;
        line.startsWith('P+') ? (flag = 0) : (flag = 1);
        if (line === 'P+00AL' || line === 'P-00AL') {
          // 残りの駒を全てflag側の持駒に移す
          for (let koma = Koma.FU; koma <= Koma.HI; koma++) {
            this.hand[flag][koma] = restKoma[koma];
          }
        } else {
          // 棋譜文字列から駒情報を抜き取る
          for (let j = 0; j <= line.length - 6; j += 4) {
            const sujiDanStr = line.substr(j + 2, 2);
            const komaStr = line.substr(j + 4, 2);
            let koma = Kyokumen.csaKomaTbl.indexOf(komaStr);
            // 00なら持駒へ
            if (sujiDanStr === '00') {
              this.hand[flag][koma & 0x07]++;
            } else {
              // それ以外は筋と段を解析の上、盤上へ
              const suji = parseInt(sujiDanStr.substr(0, 1));
              const dan = parseInt(sujiDanStr.substr(1, 1));
              this.ban[suji][dan] = koma | (flag === 0 ? SENTE : GOTE);
            }
            restKoma[koma & 0x07]--; // 駒箱から減らす
          }
        }
        continue;
      }
      // 一括表現による盤面への駒の配置
      if (line.startsWith('P')) {
        const dan = parseInt(line.substr(1, 1));
        if (Number.isNaN(dan)) throw 'dan is not a number.'; // 棋譜に変な値が入っていたら一応エラー投げとく
        for (let suji = 1; suji <= 9; suji++) {
          // 将棋の筋は右から始まるので逆に読んでいく
          const komaStr = line.substr(2 + (9 - suji) * 3, 3);
          let koma = Kyokumen.csaKomaTbl.indexOf(komaStr);
          if (koma === -1) {
            koma = Koma.EMPTY; // 該当する駒がない＞EMPTY
          } else {
            restKoma[koma & 0x07]--; // 駒箱から減らす
          }
          this.ban[suji][dan] = koma;
        }
        continue;
      }
      if (line === '+') {
        this.teban = SENTE;
        continue;
      }
      if (line === '-') {
        this.teban = GOTE;
      }
    }
  }
  // 局面表示のための文字列化
  toString() {
    let s = '';
    for (let koma = Koma.FU; koma <= Koma.HI; koma++) {
      for (let i = 0; i < this.hand[1][koma]; i++) {
        s += Koma.toString(koma);
      }
    }
    s += '\n';
    // 盤面表示
    s += '  9   8   7   6   5   4   3   2   1\n';
    s += '+---+---+---+---+---+---+---+---+---+\n';
    for (let dan = 1; dan <= 9; dan++) {
      for (let suji = 9; suji >= 1; suji--) {
        s += '|';
        s += Koma.toBanString(this.ban[suji][dan]);
      }
      s += '|' + danStr[dan] + '\n';
      s += '+---+---+---+---+---+---+---+---+---+\n';
    }
    for (let koma = Koma.FU; koma <= Koma.HI; koma++) {
      for (let i = 0; i < this.hand[0][koma]; i++) {
        s += Koma.toString(koma);
      }
    }
    s += '\n';
    return s;
  }
  // (suji, dan)にある飛び駒が、各方向に進める空きマスの数を返す。
  // 駒（敵味方とも）に当たったらその手前まで。盤の端でも止まる。
  countSlideSquares(suji, dan, dirs) {
    let count = 0;
    for (let i = 0; i < dirs.length; i++) {
      const dSuji = dirs[i][0];
      const dDan = dirs[i][1];
      let s = suji + dSuji;
      let d = dan + dDan;
      while (s >= 1 && s <= 9 && d >= 1 && d <= 9 && this.ban[s][d] === Koma.EMPTY) {
        count++;
        s += dSuji;
        d += dDan;
      }
    }
    return count;
  }
  // 玉の周り8マスにいる、手番側（teban）の駒による守りの点数を返す（上限あり）
  guardPoints(king, teban) {
    let sum = 0;
    for (let dSuji = -1; dSuji <= 1; dSuji++) {
      for (let dDan = -1; dDan <= 1; dDan++) {
        if (dSuji === 0 && dDan === 0) continue;
        const suji = king.suji + dSuji;
        const dan = king.dan + dDan;
        if (suji < 1 || suji > 9 || dan < 1 || dan > 9) continue;
        const koma = this.ban[suji][dan];
        if (!Koma.isSelf(teban, koma)) continue;
        sum += Kyokumen.GUARD_POINTS[koma & 0x0f];
      }
    }
    return sum < Kyokumen.KING_GUARD_MAX ? sum : Kyokumen.KING_GUARD_MAX;
  }
  // kingの位置にいる玉の周り8マス（盤内のみ）のうち、attacker側の駒の利きがあるマスの数を返す。
  // GenerateMoves.isSquareAttackedで8マスを1つずつ調べるのと同じ結果になるが、
  // マスごとに周りを調べ直す代わりに、攻める側の駒を起点に「どのマスに利いているか」を印付けして軽くしている。
  // 飛び駒の位置（sliderSuji等）が集めてあることが前提なので、evaluateの盤面走査の後に呼ぶこと。
  attackedSquares(king, attacker) {
    const kSuji = king.suji;
    const kDan = king.dan;
    if (kSuji < 1 || kSuji > 9 || kDan < 1 || kDan > 9) return 0;
    const defenderGyoku = (attacker === SENTE ? GOTE : SENTE) + Koma.OU;
    // 利きのあるマスの印。玉から見た位置 (段の差+1)*3 + (筋の差+1) 番目のビットを立てる（中央の4番は玉自身）
    let mark = 0;
    // (1) 1マスだけ動く利き（桂馬飛びを含む）。
    // 玉の周り8マスに届きうるのは、玉から筋±2・段±3の範囲にいる駒だけなので、その範囲だけ調べる。
    const sujiMin = kSuji - 2 < 1 ? 1 : kSuji - 2;
    const sujiMax = kSuji + 2 > 9 ? 9 : kSuji + 2;
    const danMin = kDan - 3 < 1 ? 1 : kDan - 3;
    const danMax = kDan + 3 > 9 ? 9 : kDan + 3;
    for (let suji = sujiMin; suji <= sujiMax; suji++) {
      for (let dan = danMin; dan <= danMax; dan++) {
        const koma = this.ban[suji][dan];
        if ((koma & attacker) === 0) continue;
        for (let direct = 0; direct <= 11; direct++) {
          const toSuji = suji + Koma.diffSuji[direct];
          const toDan = dan + Koma.diffDan[direct];
          // 盤外のマスは数えない（玉が盤の端にいる場合）
          if (toSuji < 1 || toSuji > 9 || toDan < 1 || toDan > 9) continue;
          const ds = toSuji - kSuji;
          const dd = toDan - kDan;
          if (ds < -1 || ds > 1 || dd < -1 || dd > 1 || (ds === 0 && dd === 0)) continue;
          const bit = 1 << ((dd + 1) * 3 + (ds + 1));
          if ((mark & bit) !== 0) continue;
          if (Koma.canMove(koma, direct)) mark |= bit;
        }
      }
    }
    // (2) 飛び利き。集めておいた飛び駒ごとに、まだ印のない周りのマスと同じ線上にあって間に駒がないかを調べる。
    // 守る側の玉はさえぎる駒として扱わない（玉の向こう側のマスへの利きも、退路を塞いでいると見なす）。
    const side = attacker === SENTE ? 0 : 1;
    const count = Kyokumen.sliderCount[side];
    for (let i = 0; i < count; i++) {
      const fromSuji = Kyokumen.sliderSuji[side][i];
      const fromDan = Kyokumen.sliderDan[side][i];
      const slider = this.ban[fromSuji][fromDan];
      for (let dd = -1; dd <= 1; dd++) {
        for (let ds = -1; ds <= 1; ds++) {
          if (ds === 0 && dd === 0) continue;
          const bit = 1 << ((dd + 1) * 3 + (ds + 1));
          if ((mark & bit) !== 0) continue;
          const suji = kSuji + ds;
          const dan = kDan + dd;
          if (suji < 1 || suji > 9 || dan < 1 || dan > 9) continue;
          const toSuji = suji - fromSuji;
          const toDan = dan - fromDan;
          // 同じ筋・同じ段・同じ斜めのいずれでもなければ届かない
          if (toSuji === 0 && toDan === 0) continue;
          if (toSuji !== 0 && toDan !== 0 && toSuji !== toDan && toSuji !== -toDan) continue;
          const stepSuji = toSuji > 0 ? 1 : toSuji < 0 ? -1 : 0;
          const stepDan = toDan > 0 ? 1 : toDan < 0 ? -1 : 0;
          // 飛び駒から見てそのマスへ向かう方向に、その駒が飛べるか（角は縦横に、香は後ろに飛べないなど）
          if (!Koma.canJump(slider, Kyokumen.DIRECTION_INDEX[(stepDan + 1) * 3 + (stepSuji + 1)]))
            continue;
          // 間のマスがすべて空き（または守る側の玉）か
          let s = fromSuji + stepSuji;
          let d = fromDan + stepDan;
          while (s !== suji || d !== dan) {
            const koma = this.ban[s][d];
            if (koma !== Koma.EMPTY && koma !== defenderGyoku) break;
            s += stepSuji;
            d += stepDan;
          }
          if (s === suji && d === dan) mark |= bit;
        }
      }
    }
    // 立っているビットの数を数える
    let n = 0;
    while (mark !== 0) {
      mark &= mark - 1;
      n++;
    }
    return n;
  }
  // 局面評価関数。駒の価値の総和に、飛・角・竜・馬の利きの加点と、
  // 玉の守りの加点、相手玉の周りへの利きの加点を加えたもの。
  // 評価方法を発展させる際はここに各基準を追記していく
  evaluate() {
    let eva = 0;
    Kyokumen.sliderCount[0] = 0;
    Kyokumen.sliderCount[1] = 0;
    // 盤上の駒の価値を全て加算
    for (let suji = 1; suji <= 9; suji++) {
      for (let dan = 1; dan <= 9; dan++) {
        const koma = this.ban[suji][dan];
        // 位置による価値調整用の係数
        let coefficient = 1;
        // 下段の香車に力有り
        if (koma === Koma.SKY) {
          coefficient = 0.91 + dan * 0.01;
        } else if (koma === Koma.GKY) {
          coefficient = 1.01 - dan * 0.01;
        }
        // 桂馬の高跳び歩の餌食
        if (koma === Koma.SKE) {
          coefficient = 0.991 + dan * 0.001;
        } else if (koma === Koma.GKE) {
          coefficient = 1.001 - dan * 0.001;
        }
        eva += Kyokumen.komaValue[koma] * coefficient;
        // 飛・角・竜・馬は、飛び利きの空きマス数に応じて加点（後手は減点）
        const komashu = koma & 0x0f;
        // 飛び駒の位置を控えておく（相手玉の周りへの利きの評価で使う）
        if (
          komashu === Koma.KYO ||
          komashu === Koma.KAK ||
          komashu === Koma.HI ||
          komashu === Koma.UMA ||
          komashu === Koma.RYU
        ) {
          const side = (koma & SENTE) !== 0 ? 0 : 1;
          const n = Kyokumen.sliderCount[side];
          Kyokumen.sliderSuji[side][n] = suji;
          Kyokumen.sliderDan[side][n] = dan;
          Kyokumen.sliderCount[side] = n + 1;
        }
        if (komashu === Koma.HI || komashu === Koma.RYU) {
          const sign = (koma & SENTE) !== 0 ? 1 : -1;
          eva +=
            sign *
            Kyokumen.SLIDE_MOVE_VALUE *
            this.countSlideSquares(suji, dan, Kyokumen.ROOK_DIRS);
        } else if (komashu === Koma.KAK || komashu === Koma.UMA) {
          const sign = (koma & SENTE) !== 0 ? 1 : -1;
          eva +=
            sign *
            Kyokumen.SLIDE_MOVE_VALUE *
            this.countSlideSquares(suji, dan, Kyokumen.BISHOP_DIRS);
        }
      }
    }
    // 持駒の価値を全て加算
    for (let teban = 0; teban < 2; teban++) {
      for (let koma = 1; koma < 8; koma++) {
        const sign = teban === 0 ? 1 : -1;
        // 歩は枚数が増える毎に価値が目減りする。一枚目（歩切れでない）は少し価値が上がる。
        const coefficient = koma !== Koma.FU ? 1 : 1.05 - this.hand[teban][1] * 0.03;
        eva += this.hand[teban][koma] * Kyokumen.komaValue[koma] * coefficient * sign;
      }
    }
    // 玉の守り。先手の守りは加点、後手の守りは減点
    eva +=
      Kyokumen.KING_GUARD_UNIT *
      (this.guardPoints(this.kingS, SENTE) - this.guardPoints(this.kingG, GOTE));
    // 相手玉の周りへの利き。先手が後手玉の周りに利かせていれば加点、後手が先手玉の周りに利かせていれば減点
    eva +=
      Kyokumen.KING_ATTACK_UNIT *
      (this.attackedSquares(this.kingG, SENTE) - this.attackedSquares(this.kingS, GOTE));
    return eva;
  }
}
// ここよりファイル入出力
// CSA形式の棋譜ファイル文字列
Kyokumen.csaKomaTbl = [
  '   ',
  'FU',
  'KY',
  'KE',
  'GI',
  'KI',
  'KA',
  'HI',
  'OU',
  'TO',
  'NY',
  'NK',
  'NG',
  '',
  'UM',
  'RY',
  '',
  '+FU',
  '+KY',
  '+KE',
  '+GI',
  '+KI',
  '+KA',
  '+HI',
  '+OU',
  '+TO',
  '+NY',
  '+NK',
  '+NG',
  '',
  '+UM',
  '+RY',
  '',
  '-FU',
  '-KY',
  '-KE',
  '-GI',
  '-KI',
  '-KA',
  '-HI',
  '-OU',
  '-TO',
  '-NY',
  '-NK',
  '-NG',
  '',
  '-UM',
  '-RY',
];
// 局面評価のための駒の価値
Kyokumen.komaValue = [
  0,
  100,
  290,
  370,
  480,
  580,
  900,
  1070,
  10000,
  580,
  580,
  580,
  580,
  0,
  1200,
  1400,
  0,
  100,
  290,
  370,
  480,
  580,
  900,
  1070,
  10000,
  580,
  580,
  580,
  580,
  0,
  1200,
  1400,
  0,
  -100,
  -290,
  -370,
  -480,
  -580,
  -900,
  -1070,
  -10000,
  -580,
  -580,
  -580,
  -580,
  0,
  -1200,
  -1400, // 後手の王～成駒～竜
];
// 飛・角・竜・馬の利き（飛び利きの空きマス）1マスあたりの加点
Kyokumen.SLIDE_MOVE_VALUE = 2;
// 飛び方向（筋の増分, 段の増分）。飛・竜は縦横、角・馬は斜め
Kyokumen.ROOK_DIRS = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
];
Kyokumen.BISHOP_DIRS = [
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
];
// 玉の守りの評価。玉の周り8マスにいる味方駒を、駒種ごとの点数で合計する。
// 金・馬・成駒（と金、成香、成桂、成銀）は5点、銀・竜は4点、その他（歩、香、桂、飛、角）は1点。
// 添字は駒種（getKomashuの値）。玉は自分の隣にはいないので0。
Kyokumen.GUARD_POINTS = [
  0,
  1,
  1,
  1,
  4,
  5,
  1,
  1,
  0,
  5,
  5,
  5,
  5,
  0,
  5,
  4, // 玉、と金、成香、成桂、成銀、（未使用）、馬、竜
];
// 守りの点数の上限。守りの基本形である金2枚＋銀1枚（5+5+4）の合計
Kyokumen.KING_GUARD_MAX = 14;
// 守りの点数1単位あたりの評価値
Kyokumen.KING_GUARD_UNIT = 3;
// 相手玉の周りのマスへの利きの評価。利きのあるマス1つあたりの評価値。
// 玉の退路を塞いでいることを評価するので、同じマスに複数の利きがあっても1マスとして数える。
Kyokumen.KING_ATTACK_UNIT = 10;
// 評価関数の盤面走査のついでに集める、飛び駒（香・角・飛・馬・竜）の位置。
// 添字0が先手、1が後手。成香は飛び駒ではないので含めない。
// 片側の飛び駒は最大で香4＋角系2＋飛系2の8枚。評価のたびに配列を作らないよう使い回す。
Kyokumen.sliderSuji = [new Array(8).fill(0), new Array(8).fill(0)];
Kyokumen.sliderDan = [new Array(8).fill(0), new Array(8).fill(0)];
Kyokumen.sliderCount = [0, 0];
// 筋・段の増分（それぞれ-1, 0, 1）から、Koma.diffSuji / diffDan の方向番号（0～7）を引く表。
// 添字は (段の増分+1)*3 + (筋の増分+1)。増分が両方0の場所は使わない。
Kyokumen.DIRECTION_INDEX = (() => {
  const table = new Array(9).fill(-1);
  for (let direct = 0; direct <= 7; direct++) {
    table[(Koma.diffDan[direct] + 1) * 3 + (Koma.diffSuji[direct] + 1)] = direct;
  }
  return table;
})();
// 起動時に走るMainクラス。静的。
class Main {
  /* 千日手の判定。履歴の末尾を現在の局面として判定する。
      同一局面（手番、盤面、持駒が同じ）が４回目の出現となったら千日手。
      その場合、最初の出現から現在までの区間で、一方だけが全ての手で
      王手をかけ続けていたなら、連続王手の千日手としてその側の反則負けとする。
      双方が王手をかけ続けていた場合、またはどちらも王手をかけ続けていない場合は、
      通常の千日手（引き分け）とする。 */
  static judgeSennichite(history, checkHistory) {
    const current = history.length - 1;
    const k = history[current];
    // 局面ハッシュ（手番を含む）が一致した場合だけ、念のため全盤面を比較して確定させる。
    // （盤面の比較は、ハッシュが一致したときしか行われないため、ほぼ負荷にならない）
    const hi = k.keyHi();
    const lo = k.keyLo();
    // 現在の局面と同一の局面が、履歴の何番目にあるか
    const sameIdx = [];
    for (let i = 0; i < history.length; i++) {
      const kyokumen = history[i];
      if (kyokumen.keyHi() === hi && kyokumen.keyLo() === lo && k.equals(kyokumen)) sameIdx.push(i);
    }
    if (sameIdx.length < 4) return Main.SENNICHITE_NONE;
    // 最初の出現から現在の手前までの各局面について、手番側が王手されているかを調べる。
    // 先手番の局面が全て王手されている＝後手が全ての手で王手をかけ続けている。
    // 後手番の局面が全て王手されている＝先手が全ての手で王手をかけ続けている。
    let senteChecking = true;
    let goteChecking = true;
    for (let n = sameIdx[0]; n < current; n++) {
      if (history[n].teban === SENTE) {
        if (!checkHistory[n]) goteChecking = false;
      } else {
        if (!checkHistory[n]) senteChecking = false;
      }
    }
    if (senteChecking && !goteChecking) return Main.SENNICHITE_SENTE_LOSE;
    if (goteChecking && !senteChecking) return Main.SENNICHITE_GOTE_LOSE;
    return Main.SENNICHITE_DRAW;
  }
  /* 起動時オプション（コマンドラインの引数）を解析する。
      「--」で始まるものはオプション、それ以外は棋譜ファイル名として扱う。
      誤りがあれば説明を表示して null を返す。 */
  static parseArgs(args) {
    const result = { sente: 'human', gote: 'ai', kifu: null };
    for (let i = 0; i < args.length; i++) {
      const arg = args[i];
      if (arg === '--help') {
        console.log(Main.USAGE);
        return null;
      }
      if (arg.startsWith('--')) {
        const eq = arg.indexOf('=');
        const name = eq < 0 ? arg : arg.substring(0, eq);
        const value = eq < 0 ? '' : arg.substring(eq + 1).toLowerCase();
        if ((name === '--sente' || name === '--gote') && (value === 'ai' || value === 'human')) {
          if (name === '--sente') result.sente = value;
          else result.gote = value;
          continue;
        }
        console.log(`オプションが正しくありません: ${arg}\n`);
        console.log(Main.USAGE);
        return null;
      }
      if (result.kifu !== null) {
        console.log(`棋譜ファイル名は1つだけ指定できます: ${arg}\n`);
        console.log(Main.USAGE);
        return null;
      }
      result.kifu = arg;
    }
    return result;
  }
  // 起動時に呼び出されるメイン関数
  // 先手・後手のプレイヤー（'ai' か 'human'）と棋譜ファイル名は、起動時オプションで指定する。
  // （引数 sente, gote を渡した場合は、起動時オプションより優先する。ライブラリとして呼ぶ場合用）
  static main(sente, gote) {
    const options = Main.parseArgs(process.argv.slice(2));
    if (options === null) return;
    const senteName = (sente ?? options.sente).toLowerCase();
    const goteName = (gote ?? options.gote).toLowerCase();
    this.player[0] = senteName === 'human' ? new Human() : new Sikou();
    this.player[1] = goteName === 'human' ? new Human() : new Sikou();
    const k = new Kyokumen();
    if (options.kifu === null) {
      k.teban = SENTE;
      k.ban = this.shokiBanmen;
    } else {
      const filename = options.kifu;
      let kifu;
      const kifuStr = fs.readFileSync('../kifu/' + filename, 'utf-8');
      kifu = kifuStr.split('\n');
      k.readCsaKifu(kifu);
    }
    // 玉位置情報をセット
    k.researchGyoku();
    // 局面ハッシュを計算（盤面を直接設定したため、ここで一から計算する）
    k.initHash();
    /* テスト用の表示
        // この局面における合法手も表示してみる
        console.log(k.toString());
        const legalTe: Te[] = GenerateMoves.generateLegalMoves(k);
        let teStr: string = '';
        console.log(`可能手：${legalTe.length}手`);
        for(let i: number = 0; i < legalTe.length; i++) {
          if(i !== 0) teStr += ', ';
          teStr += legalTe[i].toString();
        }
        console.log(teStr);
        */
    // 対戦のメインループ
    while (true) {
      // 現在の局面を履歴に残す
      this.kyokumenHistory.push(k.clone());
      // その局面の手番側が王手されているかも同時に記録する
      this.checkHistory.push(GenerateMoves.isGyokuAttacked(k, k.teban));
      // 現在の局面での合法手を生成
      const legalTe = GenerateMoves.generateLegalMoves(k);
      // 合法手が一つもない＝詰み
      if (legalTe.length === 0) {
        console.log(k.teban === SENTE ? '後手の勝ち\n' : '先手の勝ち\n');
        break;
      }
      // 千日手チェック。連続王手の千日手は、王手をかけ続けた側の反則負けとする。
      const sennichite = this.judgeSennichite(this.kyokumenHistory, this.checkHistory);
      if (sennichite === Main.SENNICHITE_DRAW) {
        console.log('【 千日手 】\n');
        break;
      }
      if (sennichite === Main.SENNICHITE_SENTE_LOSE) {
        console.log('【 連続王手の千日手 】\n先手の反則負け\n後手の勝ち\n');
        break;
      }
      if (sennichite === Main.SENNICHITE_GOTE_LOSE) {
        console.log('【 連続王手の千日手 】\n後手の反則負け\n先手の勝ち\n');
        break;
      }
      // 局面表示
      console.log(k.toString());
      let nextTe = k.teban === SENTE ? this.player[0].getNextTe(k) : this.player[1].getNextTe(k);
      // 指し手を表示
      console.log(nextTe.toString());
      // 指し手が合法手に含まれない場合は反則負け
      // 入力として合法手以外を受け付けないようにする処理は
      // UI側で対応することとする（現状、非対応）
      // 投了も不完全な対応（反則負け扱いとなる）
      if (!nextTe.contains(legalTe)) {
        console.log('合法手でない手が指されました。\n【 反則負け 】\n');
        console.log(k.teban === SENTE ? '後手の勝ち\n' : '先手の勝ち\n');
        break;
      }
      // 指し手で局面を進める
      k.move(nextTe);
      k.teban = k.teban === SENTE ? GOTE : SENTE;
    }
    // 対局終了
    console.log('【 終了図 】');
    console.log(k.toString());
  }
}
Main.shokiBanmen = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, Koma.GKY, 0, Koma.GFU, 0, 0, 0, Koma.SFU, 0, Koma.SKY, 0],
  [0, Koma.GKE, Koma.GKA, Koma.GFU, 0, 0, 0, Koma.SFU, Koma.SHI, Koma.SKE, 0],
  [0, Koma.GGI, 0, Koma.GFU, 0, 0, 0, Koma.SFU, 0, Koma.SGI, 0],
  [0, Koma.GKI, 0, Koma.GFU, 0, 0, 0, Koma.SFU, 0, Koma.SKI, 0],
  [0, Koma.GOU, 0, Koma.GFU, 0, 0, 0, Koma.SFU, 0, Koma.SOU, 0],
  [0, Koma.GKI, 0, Koma.GFU, 0, 0, 0, Koma.SFU, 0, Koma.SKI, 0],
  [0, Koma.GGI, 0, Koma.GFU, 0, 0, 0, Koma.SFU, 0, Koma.SGI, 0],
  [0, Koma.GKE, Koma.GHI, Koma.GFU, 0, 0, 0, Koma.SFU, Koma.SKA, Koma.SKE, 0],
  [0, Koma.GKY, 0, Koma.GFU, 0, 0, 0, Koma.SFU, 0, Koma.SKY, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
];
// プレイヤー情報（AIかHumanか）
Main.player = [];
// 局面履歴
Main.kyokumenHistory = [];
// 局面履歴と同じ並びで、その局面の手番側が王手されているかを記録する。
// （Kyokumen.cloneは玉の位置を複製しないため、履歴の局面からは王手判定ができない。
// そのため、局面を履歴に積む時点で判定して保持している）
// 連続王手の千日手の判定に使う。
Main.checkHistory = [];
// 千日手の判定結果
Main.SENNICHITE_NONE = 0; // 千日手ではない
Main.SENNICHITE_DRAW = 1; // 通常の千日手（引き分け）
Main.SENNICHITE_SENTE_LOSE = 2; // 先手の連続王手の千日手（先手の反則負け）
Main.SENNICHITE_GOTE_LOSE = 3; // 後手の連続王手の千日手（後手の反則負け）
// 起動時オプションの説明
Main.USAGE = [
  '使い方: node TSshogi.js [オプション] [棋譜ファイル名]',
  '',
  '  --sente=ai|human   先手をAIにするか人間にするか（省略時は human）',
  '  --gote=ai|human    後手をAIにするか人間にするか（省略時は ai）',
  '  --help             この説明を表示して終了',
  '',
  '  棋譜ファイル名     ../kifu/ にあるCSA形式の棋譜を読み込み、その局面から始める',
  '',
  '  例）node TSshogi.js --sente=ai --gote=human',
].join('\n');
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
class Human {
  getNextTe(k) {
    // 指し手を格納する変数。投了で初期化済。
    // 正しい入力があれば合法手で書き換えられる。
    const toryoPosi = new Position(0, 0);
    let te = new Te(0, toryoPosi, toryoPosi, false, Koma.EMPTY);
    // まずは合法手の生成
    const legalTe = GenerateMoves.generateLegalMoves(k);
    do {
      console.log(k.teban === SENTE ? '先手番です\n' : '後手番です\n');
      // 入力待ち
      let input = readlineSync.question('move?: ');
      // 入力が投了であれば投了となる手を生成して終了
      if (input.toUpperCase() === '%TORYO') {
        break;
      }
      // コマンドpであれば合法手一覧を出力
      if (input === 'p') {
        let teStr = '';
        console.log(`可能手：${legalTe.length}手`);
        for (let i = 0; i < legalTe.length; i++) {
          if (i !== 0) teStr += ', ';
          teStr += legalTe[i].toString();
        }
        console.log(teStr);
        continue;
      }
      // 入力内容を解析
      let promote = false;
      if (input.length === 5) {
        if (input.charAt(4) === '*') {
          promote = true;
        } else {
          console.log('入力内容が不正です（再入力）');
          continue;
        }
      }
      let fromSuji = 0,
        fromDan = 0,
        toSuji = 0,
        toDan = 0;
      fromSuji = parseInt(input.charAt(0));
      fromDan = parseInt(input.charAt(1));
      toSuji = parseInt(input.charAt(2));
      toDan = parseInt(input.charAt(3));
      if (
        Number.isNaN(fromSuji) ||
        Number.isNaN(fromDan) ||
        Number.isNaN(toSuji) ||
        Number.isNaN(toDan)
      ) {
        console.log('入力内容が不正です（再入力）');
        continue;
      }
      let koma = 0;
      // 先頭が0ならば駒打ち
      if (fromSuji === 0) {
        koma = fromDan | k.teban;
        fromDan = 0;
      }
      const from = new Position(fromSuji, fromDan);
      const to = new Position(toSuji, toDan);
      if (fromSuji !== 0) {
        // 駒を打つ手でない場合は駒を取得
        koma = k.getKomaData(from);
        // 不成不可の手（成らないと行き所のない駒になる手）は、
        // 「*」がなくても強制成として扱う
        if (!promote && GenerateMoves.mustPromote(koma, toDan)) {
          promote = true;
        }
      }
      te = new Te(koma, from, to, promote, k.getKomaData(to));
      if (!te.contains(legalTe)) {
        console.log('合法手ではありません（再入力）');
        continue;
      }
      // 全て問題なければループを抜ける
      break;
    } while (true);
    return te;
  }
}
class Sikou {
  // 一部の項目だけを指定してもよい。省略した項目はDEFAULT_CONFIGの値となる。
  constructor(config = {}) {
    // ---- 定跡（計画リスト）の状態 ----
    // 計画の準備をしたか（最初のgetNextTeで一度だけ行う）
    this.josekiInitialized = false;
    // 計画を使っている最中か
    this.josekiActive = false;
    // 選んだ戦法
    this.josekiPlan = null;
    // 計画を先頭からたどるカーソル
    this.planCursor = null;
    // 今の区間（分岐から次の分岐まで）の手
    this.planMoves = [];
    // 今の区間の各手を指し終えたか
    this.planDone = [];
    // マージン判定で計画手を却下した回数
    this.planRejects = 0;
    // このプレイヤーが指した手の数
    this.ownMoves = 0;
    // ---- 葉の1手詰めチェックの状態（探索ごとにルートで設定する） ----
    // [0]：先手が攻める側としてチェックするか（先手番の葉で調べる）、[1]：後手
    this.leafMateCheck = [false, false];
    // 計測用：葉の1手詰めチェックを呼んだ回数と、詰みが見つかった回数（探索ごと）
    this.leafMateCalls = 0;
    this.leafMateFound = 0;
    // 計測用：葉で「手番側がすでに詰まされているか」を調べた回数と、詰まされていた回数（探索ごと）
    this.leafMatedCalls = 0;
    this.leafMatedFound = 0;
    this.config = { ...Sikou.DEFAULT_CONFIG, ...config };
    this.tt = this.config.ttBits > 0 ? new TranspositionTable(this.config.ttBits) : null;
  }
  // 詰みを表す評価値は「根からの深さ」を含んでいるため、
  // 置換表には「その局面からの詰みまでの手数」の形に直して保存する。
  // （同じ局面でも、根からの深さが違えば評価値の見え方が変わるため）
  static toTTScore(score, ply) {
    if (score >= Sikou.MATE_BOUND) return score + ply;
    if (score <= -Sikou.MATE_BOUND) return score - ply;
    return score;
  }
  // 置換表から取り出した評価値を、現在の根からの深さに合わせた値に直す
  static fromTTScore(score, ply) {
    if (score >= Sikou.MATE_BOUND) return score - ply;
    if (score <= -Sikou.MATE_BOUND) return score + ply;
    return score;
  }
  getNextTe(k) {
    // 局面ハッシュを念のため計算し直す。（盤面を直接書き換えた場合などに
    // 差分更新の結果とずれていても、探索の起点を正しくするため）
    k.initHash();
    if (this.tt !== null) this.tt.newGeneration();
    // 手を格納する変数。投了で初期化しておく。
    const start = Date.now();
    // まずルート局面で詰探索を行い、詰みが見つかればその手を指す。
    // （通常の探索は読み深度までしか読めないが、詰探索はそれより深い詰みも読める）
    if (this.config.tsumeDepth > 0) {
      const tsume = new Tsume();
      const mateTe = tsume.search(k, this.config.tsumeDepth);
      if (mateTe !== null) {
        console.log(
          `（詰探索：${tsume.foundDepth}手詰め　ノード数：${tsume.nodes}　探索時間：${Date.now() - start} ms）`
        );
        return mateTe;
      }
    }
    // 葉の1手詰めチェックを、攻める側ごとに行うかどうかを決める
    const leafMateReason = this.setupLeafMateCheck(k);
    let te = new Te(0, new Position(0, 0), new Position(0, 0), false, Koma.EMPTY);
    const eva = this.negaMax(te, k, -Sikou.INFINITE, Sikou.INFINITE, 0, this.config.depth);
    if (this.leafMateCheck[0] || this.leafMateCheck[1]) {
      console.log(
        `（葉の1手詰め：先手 ${leafMateReason[0]}　後手 ${leafMateReason[1]}　1手詰め 呼び出し ${this.leafMateCalls}回・詰み ${this.leafMateFound}回　詰まされ 呼び出し ${this.leafMatedCalls}回・詰み ${this.leafMatedFound}回）`
      );
    }
    // 定跡（計画リスト）の手が使えるなら、そちらを優先する
    const planTe = this.choosePlanTe(k, te, eva);
    if (planTe !== null) te = planTe;
    this.markPlanDone(te);
    this.ownMoves++;
    const end = Date.now();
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
  setupLeafMateCheck(k) {
    this.leafMateCheck[0] = false;
    this.leafMateCheck[1] = false;
    this.leafMateCalls = 0;
    this.leafMateFound = 0;
    this.leafMatedCalls = 0;
    this.leafMatedFound = 0;
    if (k.tesu + 1 <= Sikou.LEAF_MATE_MIN_TESU) return ['無効', '無効'];
    const reason = ['無効', '無効'];
    for (let side = 0; side <= 1; side++) {
      const attacker = side === 0 ? SENTE : GOTE;
      const defender = side === 0 ? GOTE : SENTE;
      const king = k.searchGyoku(defender);
      if (king.suji < 1 || king.suji > 9 || king.dan < 1 || king.dan > 9) continue;
      // 守り側の玉の周り8マス（盤内）について、退路の数と、攻め側の利きがあるマスの数を数える。
      // 退路＝守り側の駒がなく、攻め側の利きもないマス
      let escapes = 0;
      let attacked = 0;
      for (let direct = 0; direct <= 7; direct++) {
        const suji = king.suji + Koma.diffSuji[direct];
        const dan = king.dan + Koma.diffDan[direct];
        if (suji < 1 || suji > 9 || dan < 1 || dan > 9) continue;
        const isAttacked = GenerateMoves.isSquareAttacked(k, suji, dan, defender);
        if (isAttacked) attacked++;
        if (!isAttacked && !Koma.isSelf(defender, k.ban[suji][dan])) escapes++;
      }
      // A. 持ち駒と退路による判定
      const hand = k.hand[side];
      let score = Math.min(
        hand[Koma.FU] * Sikou.LEAF_MATE_HAND_VALUE[Koma.FU],
        Sikou.LEAF_MATE_FU_MAX
      );
      for (let komashu = Koma.KYO; komashu <= Koma.HI; komashu++) {
        score += hand[komashu] * Sikou.LEAF_MATE_HAND_VALUE[komashu];
      }
      if (escapes === 0) score += Sikou.LEAF_MATE_ESCAPE0_BONUS;
      else if (escapes === 1) score += Sikou.LEAF_MATE_ESCAPE1_BONUS;
      if (score >= Sikou.LEAF_MATE_THRESHOLD) {
        this.leafMateCheck[side] = true;
        reason[side] = `有効(持ち駒 ${score}点)`;
        continue;
      }
      // B. 盤上の駒による判定
      if (escapes === 0 && attacked >= Sikou.LEAF_MATE_ATTACKED_SQUARES) {
        this.leafMateCheck[side] = true;
        reason[side] = `有効(退路0・利き${attacked}マス)`;
      }
    }
    return reason;
  }
  // ---- 定跡（計画リスト） ----
  // 最初の手番で一度だけ呼ばれ、戦法を選んで計画リストを準備する。
  // 自分の駒が初期配置のままの場合（＝対局の最初から指している場合）だけ計画を使う。
  initJoseki(k) {
    this.josekiInitialized = true;
    if (this.config.josekiMaxTe <= 0) return;
    if (!Joseki.isOwnSideInitial(k, k.teban)) return;
    const plan = Joseki.selectPlan(k.teban);
    if (plan === null) return;
    this.josekiPlan = plan;
    this.planCursor = new PlanCursor(plan, k, k.teban);
    this.josekiActive = true;
    console.log(`（定跡：${plan.name}を選択）`);
  }
  // 計画をやめる（理由を表示する）
  stopJoseki(reason) {
    this.josekiActive = false;
    const name = this.josekiPlan !== null ? this.josekiPlan.name : '';
    console.log(`（定跡：${name}の計画を終了　理由：${reason}）`);
  }
  // 指した手が計画リストの手と同じなら、その手を指し終えたことにする
  // （探索で選んだ手が、たまたま計画の手と同じだった場合も含む）
  markPlanDone(te) {
    for (let i = 0; i < this.planMoves.length; i++) {
      if (!this.planDone[i] && this.planMoves[i].equals(te)) {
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
  choosePlanTe(k, bestTe, bestEva) {
    if (!this.josekiInitialized) this.initJoseki(k);
    if (!this.josekiActive) return null;
    // 対局開始からの手数（これから指す手が何手目か）。計画は初期配置から始めているので、
    // 自分の指した手の数から求められる
    const teNum = this.ownMoves * 2 + (k.teban === SENTE ? 1 : 2);
    if (teNum > this.config.josekiMaxTe) {
      this.stopJoseki('手数の上限');
      return null;
    }
    if (GenerateMoves.isGyokuAttacked(k, k.teban)) {
      this.stopJoseki('王手をかけられた');
      return null;
    }
    for (let side = 0; side < 2; side++) {
      for (let koma = Koma.FU; koma <= Koma.HI; koma++) {
        if (k.hand[side][koma] !== 0) {
          this.stopJoseki('駒の取り合いが起きた');
          return null;
        }
      }
    }
    // 今の区間の手をすべて指し終えていたら、次の区間に進む
    // （区間の先頭が分岐なら、ここで今の盤を見て枝を選ぶ）
    while (this.planDone.every((d) => d)) {
      const segment = this.planCursor.nextSegment(k);
      if (segment === null) {
        this.stopJoseki(
          this.planCursor.noBranchMatched
            ? '分岐の条件に当てはまる枝がない'
            : '計画を全部指し終えた'
        );
        return null;
      }
      this.planMoves = segment;
      this.planDone = new Array(segment.length).fill(false);
    }
    // 今の区間でまだ指していない手のうち、今指せる最初の手を探す
    const legalTe = GenerateMoves.generateLegalMoves(k);
    let candidate = null;
    for (let i = 0; i < this.planMoves.length && candidate === null; i++) {
      if (this.planDone[i]) continue;
      for (let j = 0; j < legalTe.length; j++) {
        if (this.planMoves[i].equals(legalTe[j])) {
          // 取る駒などは実際の局面のものを使うため、合法手のほうを候補にする
          candidate = legalTe[j];
          break;
        }
      }
    }
    // 残っている手がどれも今は指せない（次の手番で指せるようになるかもしれない）
    if (candidate === null) return null;
    // 最善手と同じなら、確認するまでもなく採用
    if (candidate.equals(bestTe)) {
      console.log(`（定跡：${this.josekiPlan.name}の計画手）`);
      return candidate;
    }
    // 候補を指した後の局面を、境目（最善評価−マージン）に絞った窓で探索する。
    // 相手側から見ると「−境目 以下になるか」を調べることになる
    const threshold = bestEva - Sikou.JOSEKI_MARGIN;
    k.move(candidate);
    k.teban = k.teban === SENTE ? GOTE : SENTE;
    const dummy = new Te(0, new Position(0, 0), new Position(0, 0), false, Koma.EMPTY);
    const score = -this.negaMax(dummy, k, -threshold, -threshold + 1, 1, this.config.depth);
    k.back(candidate);
    k.teban = k.teban === SENTE ? GOTE : SENTE;
    if (score >= threshold) {
      console.log(
        `（定跡：${this.josekiPlan.name}の計画手　最善手の評価値との差は${Sikou.JOSEKI_MARGIN}以内）`
      );
      return candidate;
    }
    this.planRejects++;
    console.log(
      `（定跡：計画手 ${candidate.toString().trim()} は評価が低いため見送り（${this.planRejects}回目））`
    );
    if (this.planRejects >= Sikou.JOSEKI_REJECT_MAX) this.stopJoseki('計画手の見送りが続いた');
    return null;
  }
  // 入れ物となるteを受け取り、評価が最大となるTeを格納する
  // また、その評価値をreturnする
  // ネガαβ法では常に指し手側を正とし、最大評価を求める
  negaMax(te, k, alpha, beta, depth, depthMax) {
    // 探索深さが最大に達していたら、駒の取り合いが落ち着くまで
    // 静止探索で読み進めた上で評価を行い、探索終了
    if (depth >= depthMax) {
      const side = k.teban === SENTE ? 0 : 1;
      // 葉の詰みチェック（2）：直前に指した側（相手）が攻める側としてチェック対象なら、
      // 葉の手番側がすでに詰まされていないかを調べる。
      // 葉では合法手を生成しないため、最後の1手で詰まされた局面も、このチェックがなければ
      // そのまま静止探索で普通の評価値になってしまう。
      // 王手を受けていて逃れる手が1つもなければ、合法手がない場合と同じく詰まされた評価値を返す
      if (this.leafMateCheck[1 - side]) {
        if (GenerateMoves.isGyokuAttacked(k, k.teban)) {
          this.leafMatedCalls++;
          if (!GenerateMoves.hasLegalEvasion(k)) {
            this.leafMatedFound++;
            return -(Sikou.INFINITE - depth);
          }
        }
      }
      // 葉の詰みチェック（1）：手番側が攻める側としてチェック対象なら、1手詰めを調べる。
      // 詰みがあれば、次の手（depth + 1）で詰ませる評価値を返す
      if (this.leafMateCheck[side]) {
        this.leafMateCalls++;
        if (Tsume.hasMateInOne(k)) {
          this.leafMateFound++;
          return Sikou.INFINITE - (depth + 1);
        }
      }
      return this.quiescence(k, alpha, beta, 0);
    }
    // この局面からの残りの探索深さ
    const remaining = depthMax - depth;
    // 置換表を参照する。見つかったエントリの最善手は、手の並べ替えで先頭にする。
    const tt = this.tt;
    let hi = 0;
    let lo = 0;
    let ttMove = 0;
    if (tt !== null) {
      hi = k.keyHi();
      lo = k.keyLo();
      if (tt.probe(hi, lo)) {
        ttMove = tt.hitMove;
        // 十分深く読んだ結果であれば、探索せずにその評価値を使う。
        // ただし根（depth 0）では、指す手を確定させる必要があるため使わない。
        if (depth > 0 && tt.hitDepth >= remaining) {
          const score = Sikou.fromTTScore(tt.hitScore, depth);
          if (tt.hitFlag === TranspositionTable.EXACT) return score;
          if (tt.hitFlag === TranspositionTable.LOWER && score >= beta) return score;
          if (tt.hitFlag === TranspositionTable.UPPER && score <= alpha) return score;
        }
      }
    }
    // 探索前のαを保存しておく（置換表に保存する評価値の種類の判定に使う）
    const alphaOrig = alpha;
    // まずは合法手の生成
    let legalTe = GenerateMoves.generateLegalMoves(k);
    // 合法手がない＝この局面の手番側は詰まされている。
    // 早く詰ませる（遅く詰まされる）ほど評価が高くなるよう、深さを加味する
    if (legalTe.length === 0) {
      return -(Sikou.INFINITE - depth);
    }
    // 良さそうな手から先に読むことで、βカットが起こりやすくなる
    Sikou.orderMoves(legalTe, ttMove);
    // 最大となる候補手の評価値
    let maxEva = -Sikou.INFINITE;
    // 合法手の内の一つを一手指してみて、その評価値を取得
    // 評価値が良ければmaxTe、maxEvaを更新
    for (let i = 0; i < legalTe.length; i++) {
      const tempTe = legalTe[i];
      k.move(tempTe);
      k.teban = k.teban === SENTE ? GOTE : SENTE;
      // 次の局面の評価値を更に探索する
      // nextTempTeは現時点では次の深さに渡すダミーでしかない（読み筋を表示する際は必要となる
      let nextTempTe = new Te(0, new Position(0, 0), new Position(0, 0), false, Koma.EMPTY);
      const tempEva = -this.negaMax(nextTempTe, k, -beta, -alpha, depth + 1, depthMax);
      // 忘れずに局面を戻す
      k.back(tempTe);
      k.teban = k.teban === SENTE ? GOTE : SENTE;
      // 評価値およびαβの更新、βカット
      if (tempEva > maxEva) {
        maxEva = tempEva;
        if (maxEva > alpha) alpha = maxEva;
        te.koma = tempTe.koma;
        te.from = tempTe.from;
        te.to = tempTe.to;
        te.promote = tempTe.promote;
        te.capture = tempTe.capture;
        if (tempEva >= beta) break;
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
    if (tt !== null) {
      let flag;
      if (maxEva <= alphaOrig) {
        flag = TranspositionTable.UPPER;
      } else if (maxEva >= beta) {
        flag = TranspositionTable.LOWER;
      } else {
        flag = TranspositionTable.EXACT;
      }
      const move = flag === TranspositionTable.UPPER ? 0 : TranspositionTable.packMove(te);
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
  static scoreMove(te, ttMove) {
    let score = 0;
    if (ttMove !== 0 && TranspositionTable.packMove(te) === ttMove) {
      score += 10000000;
    }
    if (te.capture !== Koma.EMPTY) {
      const victim = Math.abs(Kyokumen.komaValue[te.capture]);
      const attacker = Math.abs(Kyokumen.komaValue[te.koma]);
      score += 100000 + victim * 10 - attacker;
    }
    if (te.promote) {
      const gain =
        Math.abs(Kyokumen.komaValue[te.koma | Koma.PROMOTE]) -
        Math.abs(Kyokumen.komaValue[te.koma]);
      score += 1000 + gain;
    }
    return score;
  }
  // 与えられた手のリストを、優先度の高い順にその場で並べ替える。
  // 優先度が同じ手は元の順序を保つ（安定）。
  // リストは短く、同順位の手が多いため、挿入ソートを用いる。
  static orderMoves(list, ttMove = 0) {
    const n = list.length;
    const scores = new Array(n);
    for (let i = 0; i < n; i++) {
      scores[i] = Sikou.scoreMove(list[i], ttMove);
    }
    for (let i = 1; i < n; i++) {
      const te = list[i];
      const score = scores[i];
      let j = i - 1;
      while (j >= 0 && scores[j] < score) {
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
  quiescence(k, alpha, beta, qDepth) {
    const standPat = k.teban === SENTE ? k.evaluate() : -k.evaluate();
    if (qDepth >= Sikou.QS_DEPTH_MAX) return standPat;
    if (standPat >= beta) return standPat;
    if (standPat > alpha) alpha = standPat;
    const captures = GenerateMoves.generateCaptureMoves(k);
    Sikou.orderMoves(captures);
    let maxEva = standPat;
    for (let i = 0; i < captures.length; i++) {
      const tempTe = captures[i];
      k.move(tempTe);
      k.teban = k.teban === SENTE ? GOTE : SENTE;
      const tempEva = -this.quiescence(k, -beta, -alpha, qDepth + 1);
      k.back(tempTe);
      k.teban = k.teban === SENTE ? GOTE : SENTE;
      if (tempEva > maxEva) {
        maxEva = tempEva;
        if (maxEva > alpha) alpha = maxEva;
        if (tempEva >= beta) break;
      }
    }
    return maxEva;
  }
}
Sikou.INFINITE = 99999;
// 静止探索で、探索限界からさらに読み進める最大の深さ
Sikou.QS_DEPTH_MAX = 6;
// この値以上（以下）の評価値は、詰みを表すものとして扱う
Sikou.MATE_BOUND = Sikou.INFINITE - 100;
// 省略された項目に使われる既定値
Sikou.DEFAULT_CONFIG = {
  depth: 5,
  josekiMaxTe: 40,
  tsumeDepth: 7,
  ttBits: 20,
};
// ---- 葉の1手詰めチェック ----
// 探索の葉（静止探索に入る直前）で、次の2つを調べて詰みの評価値を返す。
//   (1) 手番側に1手詰めがあるか（手番側が攻める側のとき）
//   (2) 手番側がすでに詰まされているか（直前に指した側が攻める側のとき）
// 序中盤では空振りが多く重いだけなので、探索の開始時（ルート）に攻める側ごとに
// 「詰みそうな状況か」を判定し、その探索全体でチェックするかどうかを決める。
// これから指す手がこの手数以内なら、葉の1手詰めチェックをしない
Sikou.LEAF_MATE_MIN_TESU = 36;
// 「詰みそう度」（攻め側の持ち駒点＋守り側の玉の退路ボーナス）がこの値以上ならチェックする
Sikou.LEAF_MATE_THRESHOLD = 1100;
// 詰みそう度を計算するための持ち駒の点数（評価関数の駒の価値とは別。インデックスは駒種）。
// 金はトドメの駒として高く、角は詰ます状況が多くないため低く、飛は金より少し上とする
Sikou.LEAF_MATE_HAND_VALUE = [0, 100, 290, 370, 480, 800, 600, 900];
// 歩は何枚持っていてもこの点数まで
Sikou.LEAF_MATE_FU_MAX = 100;
// 守り側の玉の退路（移動可能マス）が0マス・1マスのときの加点
Sikou.LEAF_MATE_ESCAPE0_BONUS = 150;
Sikou.LEAF_MATE_ESCAPE1_BONUS = 50;
// 退路が0マスで、玉の周り8マスのうち攻め側の利きがあるマスがこの数以上なら、
// 持ち駒に関係なくチェックする（盤上の駒だけで詰む形を拾うため）
Sikou.LEAF_MATE_ATTACKED_SQUARES = 3;
// 計画手を採用する条件の余裕（通常探索の最善評価から、これだけ低くても採用する）。歩1枚分
Sikou.JOSEKI_MARGIN = 100;
// 計画手がマージン判定でこの回数却下されたら、計画をやめる
Sikou.JOSEKI_REJECT_MAX = 3;
class Position {
  constructor(suji = 0, dan = 0) {
    this.suji = suji;
    this.dan = dan;
  }
  equals(p) {
    return p.suji === this.suji && p.dan === this.dan;
  }
  clone() {
    return new Position(this.suji, this.dan);
  }
  // 現在のPositionから駒の動いた位置を示す新規Positionインスタンスを生成する
  makeMovedPosition(direct) {
    const newPosi = this.clone();
    newPosi.add(direct);
    return newPosi;
  }
  // 位置を動かす
  add(num1, num2) {
    if (num2 === undefined) {
      this.suji += Koma.diffSuji[num1];
      this.dan += Koma.diffDan[num1];
    } else {
      this.suji += num1;
      this.dan += num2;
    }
  }
  // 逆方向への動き
  sub(num1, num2) {
    if (num2 === undefined) {
      this.suji -= Koma.diffSuji[num1];
      this.dan -= Koma.diffDan[num1];
    } else {
      this.suji -= num1;
      this.dan -= num2;
    }
  }
  // 絶対座標で設定
  change(suji, dan) {
    this.suji = suji;
    this.dan = dan;
  }
}
class Te {
  constructor(koma, from, to, promote, capture) {
    this.koma = koma;
    this.from = from;
    this.to = to;
    this.promote = promote;
    this.capture = capture;
  }
  equals(te) {
    return (
      te.koma === this.koma &&
      te.from.suji === this.from.suji &&
      te.from.dan === this.from.dan &&
      te.to.suji === this.to.suji &&
      te.to.dan === this.to.dan &&
      te.promote === this.promote
    );
  }
  // 引数としてTeの配列を受け取り、その配列に自身が含まれるかチェック
  contains(list) {
    for (let i = 0; i < list.length; i++) {
      if (this.equals(list[i])) return true;
    }
    return false;
  }
  clone() {
    return new Te(this.koma, this.from, this.to, this.promote, this.capture);
  }
  // 手の文字列化
  toString() {
    return (
      sujiStr[this.to.suji] +
      danStr[this.to.dan] +
      Koma.toString(this.koma) +
      (this.promote ? '成' : '') +
      (this.from.suji === 0 ? '打    ' : `(${sujiStr[this.from.suji] + danStr[this.from.dan]})`) +
      (this.promote ? '' : '  ')
    );
  }
}
/* 置換表。局面ハッシュをキーに、その局面で行った探索の結果を保持する。
   同じ局面に別の手順で再び行き着いたとき（transposition）や、
   前の手番で読んだ局面に再び出会ったときに、探索結果を再利用するためのもの。

   エントリ数は2の累乗（1 << bits）個。局面ハッシュの下位bitsで格納位置を決め、
   同じ位置に別の局面が来た場合は、置き換え方針（storeを参照）に従う。
   速度とメモリ効率のため、エントリの各項目は型付き配列に分けて持つ。 */
class TranspositionTable {
  constructor(bits) {
    this.generation = 0;
    // probeで見つかったエントリの内容の受け渡し用。
    // 探索中に何度も呼ばれるため、オブジェクトを都度生成せずプロパティに入れて返す。
    this.hitScore = 0;
    this.hitDepth = 0;
    this.hitFlag = 0;
    this.hitMove = 0;
    const size = 1 << bits;
    this.mask = size - 1;
    this.keyHi = new Int32Array(size);
    this.keyLo = new Int32Array(size);
    this.scores = new Float64Array(size);
    this.depths = new Int8Array(size);
    this.flags = new Uint8Array(size);
    this.ages = new Uint8Array(size);
    this.moves = new Int32Array(size);
  }
  // 新しい探索（一手ごと）の開始時に呼ぶ。
  // 前の探索で書き込んだエントリは、古いものとして上書きされやすくなる。
  newGeneration() {
    this.generation = (this.generation + 1) & 0xff;
  }
  // 全エントリを消去する
  clear() {
    this.flags.fill(0);
    this.generation = 0;
  }
  // 局面のキーでエントリを探す。見つかればtrueを返し、hit〜プロパティに内容を入れる。
  probe(hi, lo) {
    const idx = lo & this.mask;
    if (this.flags[idx] !== 0 && this.keyHi[idx] === hi && this.keyLo[idx] === lo) {
      this.hitScore = this.scores[idx];
      this.hitDepth = this.depths[idx];
      this.hitFlag = this.flags[idx];
      this.hitMove = this.moves[idx];
      return true;
    }
    return false;
  }
  // エントリを書き込む。
  // 置き換え方針：同じ世代（今回の探索）で書き込まれた、より深く読んだ結果は残す。
  // それ以外（空き、前の世代、同じ深さ以上の結果）は上書きする。
  store(hi, lo, depth, score, flag, move) {
    const idx = lo & this.mask;
    if (this.flags[idx] !== 0 && this.ages[idx] === this.generation && this.depths[idx] > depth) {
      return;
    }
    this.keyHi[idx] = hi;
    this.keyLo[idx] = lo;
    this.scores[idx] = score;
    this.depths[idx] = depth > 127 ? 127 : depth;
    this.flags[idx] = flag;
    this.ages[idx] = this.generation;
    this.moves[idx] = move;
  }
  // 手を整数に圧縮する（局面ごとの最善手の保存用）。手が無い場合の0とは区別できる。
  // 駒（6bit）、移動元の筋と段（各4bit）、移動先の筋と段（各4bit）、成り（1bit）。
  static packMove(te) {
    return (
      te.koma |
      (te.from.suji << 6) |
      (te.from.dan << 10) |
      (te.to.suji << 14) |
      (te.to.dan << 18) |
      ((te.promote ? 1 : 0) << 22)
    );
  }
}
// 評価値の種類
TranspositionTable.EXACT = 1; // 正確な評価値
TranspositionTable.LOWER = 2; // 評価値は下限（βカットが起き、これ以上の可能性がある）
TranspositionTable.UPPER = 3; // 評価値は上限（αを超える手がなく、これ以下の可能性がある）
/* 詰探索（深さ優先探索、反復深化）
  攻め方は王手の手だけ、受け方は全ての合法手（＝王手回避）を読む。
  攻め方は「どれか一手で詰ませられればよい」(OR)、
  受け方は「全ての応手で詰んでいなければならない」(AND)という交互の構造。
  評価値は使わず、詰むかどうかだけを判定する。
  手数の上限は反復深化で1手詰め、3手詰め、5手詰め…と浅い方から順に試すため、
  最短の詰みが見つかる。ノード数の上限は既定では設けない（手数の上限があるので探索は必ず終わる）。
  コンストラクタでノード数の上限を指定した場合は、それに達した時点で打ち切って詰みなしとして扱う。 */
class Tsume {
  // nodeMaxを省略した場合は、ノード数の上限なし
  constructor(nodeMax = Tsume.NODE_UNLIMITED) {
    // 探索したノード数
    this.nodes = 0;
    // ノード数の上限に達して打ち切ったか
    this.aborted = false;
    // 詰みが見つかった手数
    this.foundDepth = 0;
    // 根での詰ませる最初の一手
    this.rootTe = null;
    this.nodeMax = nodeMax;
  }
  /* 手番側から見て、depthMax手以内の詰みがあればその最初の一手を返す。なければnull。
      局面kは探索中に書き換えるが、リターン時には元に戻っている。
      （手番k.tebanは探索中に手を指す度に入れ替え、戻す） */
  search(k, depthMax) {
    this.nodes = 0;
    this.aborted = false;
    this.foundDepth = 0;
    this.rootTe = null;
    // 詰みの手数は奇数（攻め方の手で終わる）なので、1手詰めから2手ずつ深くする
    for (let depth = 1; depth <= depthMax; depth += 2) {
      if (this.orNode(k, depth, true)) {
        this.foundDepth = depth;
        return this.rootTe;
      }
      // 上限に達していたら、これ以上深くしても読み切れない
      if (this.aborted) break;
    }
    return null;
  }
  /* 手番側に1手詰めがあるかだけを返す（探索の葉での1手詰めチェック用）。
      search(k, 1) と同じ判定だが、ノード数の数えや最初の一手の記録をしない分だけ軽い。
      局面kは途中で書き換えるが、リターン時には元に戻っている。 */
  static hasMateInOne(k) {
    const checkTe = GenerateMoves.generateCheckMoves(k);
    for (let i = 0; i < checkTe.length; i++) {
      const te = checkTe[i];
      k.move(te);
      k.teban = k.teban === SENTE ? GOTE : SENTE;
      // 王手をかけた後、受け方に逃れる手が1つもなければ詰み
      const mated = !GenerateMoves.hasLegalEvasion(k);
      k.back(te);
      k.teban = k.teban === SENTE ? GOTE : SENTE;
      if (mated) return true;
    }
    return false;
  }
  // 攻め方の手番。残りdepth手（攻め方の手を含む）以内に詰ませられるかを返す。
  orNode(k, depth, isRoot) {
    if (depth <= 0) return false;
    if (this.nodes >= this.nodeMax) {
      this.aborted = true;
      return false;
    }
    this.nodes++;
    const checkTe = GenerateMoves.generateCheckMoves(k);
    for (let i = 0; i < checkTe.length; i++) {
      const te = checkTe[i];
      k.move(te);
      k.teban = k.teban === SENTE ? GOTE : SENTE;
      const mated = this.andNode(k, depth - 1);
      // 忘れずに局面を戻す
      k.back(te);
      k.teban = k.teban === SENTE ? GOTE : SENTE;
      if (mated) {
        if (isRoot) this.rootTe = te;
        return true;
      }
      // 打ち切られた後は、これ以上読んでも結果が信用できない
      if (this.aborted) return false;
    }
    return false;
  }
  // 受け方の手番。残りdepth手（受け方の手を含む）以内に全ての応手を詰ませられるかを返す。
  andNode(k, depth) {
    if (this.nodes >= this.nodeMax) {
      this.aborted = true;
      return false;
    }
    this.nodes++;
    // 手数を使い切っている（攻め方の最後の王手の直後）なら、詰んでいるかどうかだけを判定する。
    // 応手を全て生成する必要はなく、逃れる手が1つでも見つかれば詰みではない
    if (depth <= 0) return !GenerateMoves.hasLegalEvasion(k);
    // 王手がかかっているので、合法手は王手回避の手だけになる
    const legalTe = GenerateMoves.generateLegalMoves(k);
    // 応手がなければ詰み
    if (legalTe.length === 0) return true;
    for (let i = 0; i < legalTe.length; i++) {
      const te = legalTe[i];
      k.move(te);
      k.teban = k.teban === SENTE ? GOTE : SENTE;
      const mated = this.orNode(k, depth - 1, false);
      k.back(te);
      k.teban = k.teban === SENTE ? GOTE : SENTE;
      // 一つでも逃れられる応手があれば失敗。
      // （打ち切られた場合も、falseが返るのでここで抜ける）
      if (!mated) return false;
    }
    return true;
  }
}
// ノード数の上限を設けないことを表す値（既定）
Tsume.NODE_UNLIMITED = Infinity;
/* 局面ハッシュ（Zobrist hash）用の乱数表。
   局面を表す64bitのキーを、32bitずつ二つ（Hi/Lo）に分けて扱う。
   JavaScriptのnumberは64bitの整数ビット演算ができず、BigIntは遅いため。
   乱数は固定の種から生成するので、実行のたびに値が変わることはない
   （ハッシュ値を保存して後から使う場合も、同じ値が得られる）。 */
class Zobrist {
  // 乱数の生成（mulberry32）。
  // xorshift系の乱数はビット演算に対して線形で、キー同士のXORに規則性が残りやすいため、
  // 乗算を含む非線形の乱数を用いる。
  // zeroEveryが1以上の場合、その個数ごとの先頭（添字がzeroEveryの倍数）のキーを0にする。
  static makeKeys(count, seed, zeroEvery) {
    const keys = new Int32Array(count);
    let a = seed | 0;
    for (let i = 0; i < count; i++) {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      keys[i] = (t ^ (t >>> 14)) | 0;
      if (zeroEvery > 0 && i % zeroEvery === 0) keys[i] = 0;
    }
    return keys;
  }
}
// 持駒の枚数の上限+1（最も多い歩でも18枚なので、枚数は0～18）
Zobrist.HAND_MAX = 19;
// 盤上の升の数
Zobrist.SQUARES = 81;
// 駒コードの種類数（先手後手や成りのフラグを含めた0x00～0x3F）
Zobrist.KOMA_KINDS = 64;
// 盤上の駒用。添字は「駒コード × 81 + 升の番号」。升の番号は (筋-1)*9 + (段-1)。
Zobrist.boardHi = Zobrist.makeKeys(Zobrist.KOMA_KINDS * Zobrist.SQUARES, 0x1badc0de, 0);
Zobrist.boardLo = Zobrist.makeKeys(Zobrist.KOMA_KINDS * Zobrist.SQUARES, 0x2f6e2b1d, 0);
// 持駒用。添字は「(先手後手 × 8 + 駒種) × HAND_MAX + 枚数」。
// 枚数0のキーは0とする（持っていない駒は、ハッシュに何も寄与しない）。
Zobrist.handHi = Zobrist.makeKeys(2 * 8 * Zobrist.HAND_MAX, 0x3c6ef372, Zobrist.HAND_MAX);
Zobrist.handLo = Zobrist.makeKeys(2 * 8 * Zobrist.HAND_MAX, 0x4a7484aa, Zobrist.HAND_MAX);
// 後手番のときだけ加えるキー
Zobrist.tebanHi = Zobrist.makeKeys(1, 0x5cb0a9dc, 0)[0];
Zobrist.tebanLo = Zobrist.makeKeys(1, 0x6dc7e0b3, 0)[0];

Main.main();
