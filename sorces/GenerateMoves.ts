// 合法手の候補リストを生成する静的クラス
class GenerateMoves {
  /* 手を指した後に自身の玉に王手がかかっていないか、
    つまり自殺手や王手放置となっていないかをチェックし、取り除く*/
  static removeSelfMate(k: Kyokumen, list: Te[]): Te[] {
    const removed: Te[] = [];
    // Kyokumen.moveは手番を変更しないので、手を指す側の手番はここで固定できる
    const teban: number = k.teban;
    for (let i: number = 0; i < list.length; i++) {
      const te: Te = list[i];
      k.move(te);
      const attacked: boolean = this.isGyokuAttacked(k, teban);
      // 忘れずに局面を戻しておく
      k.back(te);
      // 直接の利き、飛び利きのいずれも問題なかったのでリストに加える
      if (!attacked) removed.push(te);
    }
    return removed;
  }

  // tebanの側の玉に、相手の駒の利き（王手）があるかを判定する
  // Positionを生成せず、筋と段を数値のまま扱うことで軽量化している
  static isGyokuAttacked(k: Kyokumen, teban: number): boolean {
    const gyokuPosition: Position = k.searchGyoku(teban);
    return this.isSquareAttacked(k, gyokuPosition.suji, gyokuPosition.dan, teban);
  }

  // (suji, dan)のマスに、tebanの相手側の駒が利いているかを判定する。
  // 王手の判定（isGyokuAttacked）のほか、評価関数で相手玉の周りのマスへの利きを数えるのにも使う。
  // 飛び利きを調べる際、teban側の玉はさえぎる駒として扱わない（すり抜ける）。
  // 玉の隣のマスを調べるとき、玉の向こう側から来る飛び利きも、玉の退路を塞いでいると見なすため。
  // 王手の判定では玉のマス自体を調べるので、この扱いは結果に影響しない。
  static isSquareAttacked(k: Kyokumen, targetSuji: number, targetDan: number, teban: number): boolean {
    const selfGyoku: number = teban + Koma.OU;

    // 周辺（桂馬飛びを含む）から相手の駒が利いていたら真
    for (let direct: number = 0; direct <= 11; direct++) {
      const koma: number = k.getKoma(targetSuji - Koma.diffSuji[direct], targetDan - Koma.diffDan[direct]);
      if (Koma.isEnemy(teban, koma) && Koma.canMove(koma, direct)) return true;
    }

    // ８方向からの飛び利きがあったら真
    for (let direct: number = 0; direct <= 7; direct++) {
      const diffSuji: number = Koma.diffSuji[direct];
      const diffDan: number = Koma.diffDan[direct];
      let suji: number = targetSuji - diffSuji;
      let dan: number = targetDan - diffDan;
      // 盤内にいる間、調べるマスから離れる方向に一マスずつ調べる
      while (suji >= 1 && suji <= 9 && dan >= 1 && dan <= 9) {
        const koma: number = k.ban[suji][dan];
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
  static mustPromote(koma: number, toDan: number): boolean {
    const komashu: number = Koma.getKomashu(koma);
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
  static addTe(k: Kyokumen, list: Te[], teban: number, koma: number, from: Position, to: Position): void {
    // 先手後手でほぼ同じ処理を二回書きたくないので
    // 先手後手で変化する条件部分だけ前もって変数にしておく
    let dan: number, fluctuation: number;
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
      const te: Te = new Te(koma, from, to, true, k.getKomaData(to));
      list.push(te);
      return;
    }
    // 三段目以上(後手なら七段目以下)で、成れる駒は
    // 成と不成の両方を生成して追加
    if ((to.dan * fluctuation <= (dan + fluctuation * 2) * fluctuation ||
      from.dan * fluctuation <= (dan + fluctuation * 2) * fluctuation) && Koma.canPromote(koma)) {
      const tePromote: Te = new Te(koma, from, to, true, k.getKomaData(to));
      list.push(tePromote);
      const te: Te = new Te(koma, from, to, false, k.getKomaData(to));
      list.push(te);
      return;
    }
    // どれにも該当しない場合は不成のみ生成
    const te: Te = new Te(koma, from, to, false, k.getKomaData(to));
    list.push(te);
  }

  /* 打ち歩詰めになっていないかチェックする
   相手の玉頭に歩を打つ手であった場合、その手で一手すすめて
   generateLegalMovesを実行し、合法手がない場合は
   詰んでいる→打ち歩詰めということになる */
  static isUtifudume(k: Kyokumen, te: Te): boolean {
    // 駒を打つ手でなければ打ち歩詰めではない
    if (te.from.suji !== 0) return false;
    // 駒が歩でなければ打ち歩詰めではない
    if (Koma.getKomashu(te.koma) !== Koma.FU) return false;
    // 下準備。手番が入れ替わり立ち代わり必要となるので、最初に取得しておく
    let teban: number, tebanEnemy: number;
    if (Koma.isSente(te.koma)) {
      teban = SENTE;
      tebanEnemy = GOTE;
    } else {
      teban = GOTE;
      tebanEnemy = SENTE;
    }

    // 相手の玉と打った歩の位置関係をチェック
    const gyokuPosition: Position = k.searchGyoku(tebanEnemy);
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
    const canEscape: boolean = this.hasLegalEvasion(k);
    // リターン前に忘れずに局面を戻す
    k.back(te);
    k.teban = teban;
    return !canEscape;
  }

  // 盤上の手番側の駒を動かす手を生成し、listに追加する
  // capturesOnlyがtrueの場合は、駒を取る手だけを生成する
  static generateBoardMoves(list: Te[], k: Kyokumen, capturesOnly: boolean): void {
    for (let suji: number = 1; suji <= 9; suji++) {
      const column: number[] = k.ban[suji];
      for (let dan: number = 1; dan <= 9; dan++) {
        const koma: number = column[dan];
        // 駒が手番側の駒か確認し、手番側の駒であれば動かしてみる
        // （Positionは手番側の駒のマスでだけ生成する）
        if (Koma.isSelf(k.teban, koma)) {
          const from: Position = new Position(suji, dan);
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
  static generateCaptureMoves(k: Kyokumen): Te[] {
    const list: Te[] = [];
    this.generateBoardMoves(list, k, true);
    // 自殺手や王手放置を除外する
    return this.removeSelfMate(k, list);
  }

  // 与えられた局面における合法手を生成する
  static generateLegalMoves(k: Kyokumen): Te[] {
    const list: Te[] = [];

    // 盤上の駒を動かす手を生成
    this.generateBoardMoves(list, k, false);

    // 持駒を打つ手を生成
    // 手番側の持駒を参照する変数を用意
    const hand: number[] = k.teban === 0x10 ? k.hand[0] : k.hand[1];
    // 駒を打つ手の移動元。全ての打つ手で共有する（書き換えは行わない）
    const dropFrom: Position = new Position(0, 0);
    // 持駒を歩から飛まで順にチェックする
    for (let koma: number = Koma.FU; koma <= Koma.HI; koma++) {
      // 該当する駒が持駒になければcontinue
      if (hand[koma] === 0) continue;

      // 盤面を順にチェック
      for (let suji: number = 1; suji <= 9; suji++) {
        // 駒が歩の場合は二歩チェック
        if (koma === Koma.FU && this.isNifu(k, suji)) continue;

        const column: number[] = k.ban[suji];
        for (let dan: number = 1; dan <= 9; dan++) {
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
          const to: Position = new Position(suji, dan);
          // ようやく手の生成
          const te: Te = new Te(k.teban | koma, dropFrom, to, false, Koma.EMPTY);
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
    return this.removeSelfMate(k, list)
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
  static hasLegalEvasion(k: Kyokumen): boolean {
    const teban: number = k.teban;
    const work: Te[] = GenerateMoves.evasionWork;

    // 1. 玉を動かす手
    const king: Position = k.searchGyoku(teban);
    const gs: number = king.suji;
    const gd: number = king.dan;
    if (gs >= 1 && gs <= 9 && gd >= 1 && gd <= 9) {
      work.length = 0;
      this.generateOneKomaMoves(work, k, k.ban[gs][gd], new Position(gs, gd));
      for (let i: number = 0; i < work.length; i++) {
        if (this.isLegalMove(k, work[i], teban)) return true;
      }
    }

    // 2. 盤上の他の駒を動かす手
    for (let suji: number = 1; suji <= 9; suji++) {
      const column: number[] = k.ban[suji];
      for (let dan: number = 1; dan <= 9; dan++) {
        const koma: number = column[dan];
        if (!Koma.isSelf(teban, koma) || Koma.getKomashu(koma) === Koma.OU) continue;
        work.length = 0;
        const from: Position = new Position(suji, dan);
        this.generateOneKomaMoves(work, k, koma, from);
        this.generateOneKomaJumps(work, k, koma, from);
        for (let i: number = 0; i < work.length; i++) {
          if (this.isLegalMove(k, work[i], teban)) return true;
        }
      }
    }

    // 3. 持ち駒を打つ手（合駒）。玉から8方向に延びる空きマスにだけ打つ
    if (gs < 1 || gs > 9 || gd < 1 || gd > 9) return false;
    const hand: number[] = teban === SENTE ? k.hand[0] : k.hand[1];
    let hasHand: boolean = false;
    for (let komashu: number = Koma.FU; komashu <= Koma.HI; komashu++) {
      if (hand[komashu] > 0) hasHand = true;
    }
    if (!hasHand) return false;
    const dropFrom: Position = new Position(0, 0);
    for (let direct: number = 0; direct <= 7; direct++) {
      const dSuji: number = Koma.diffSuji[direct];
      const dDan: number = Koma.diffDan[direct];
      let suji: number = gs + dSuji;
      let dan: number = gd + dDan;
      while (suji >= 1 && suji <= 9 && dan >= 1 && dan <= 9 && k.ban[suji][dan] === Koma.EMPTY) {
        for (let komashu: number = Koma.FU; komashu <= Koma.HI; komashu++) {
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
          const te: Te = new Te(teban | komashu, dropFrom, new Position(suji, dan), false, Koma.EMPTY);
          if (komashu === Koma.FU && this.isUtifudume(k, te)) continue;
          if (this.isLegalMove(k, te, teban)) return true;
        }
        suji += dSuji;
        dan += dDan;
      }
    }
    return false;
  }

  // hasLegalEvasionの作業用。呼び出しのたびに配列を作らないよう使い回す。
  // （打ち歩詰めの判定から hasLegalEvasion が入れ子で呼ばれることがあるが、
  //   それは3（打つ手）の段階で、この配列はもう使っていないので問題ない）
  private static readonly evasionWork: Te[] = [];

  // 手を指した後に、teban側の玉に王手がかかっていない（自殺手・王手放置でない）かを返す
  private static isLegalMove(k: Kyokumen, te: Te, teban: number): boolean {
    k.move(te);
    const attacked: boolean = this.isGyokuAttacked(k, teban);
    k.back(te);
    return !attacked;
  }

  // 【検証用】王手生成の旧実装（素朴な実装）。探索では使わない。
  // 「全合法手を生成してから、指した後に相手玉へ利きがあるかで絞る」ため遅いが、
  // 確実に正しい結果を返すので、高速化した generateCheckMoves の結果と突き合わせて、
  // 王手の漏れや余分な手がないかを確かめるために残している。
  // （打ち歩詰めは合法手の生成時点で除外されているので、ここでは考慮不要）
  static generateCheckMovesNaive(k: Kyokumen): Te[] {
    const legalTe: Te[] = this.generateLegalMoves(k);
    const enemy: number = k.teban === SENTE ? GOTE : SENTE;
    const list: Te[] = [];
    for (let i: number = 0; i < legalTe.length; i++) {
      const te: Te = legalTe[i];
      k.move(te);
      const check: boolean = this.isGyokuAttacked(k, enemy);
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
  static generateCheckMoves(k: Kyokumen): Te[] {
    const teban: number = k.teban;
    const enemy: number = teban === SENTE ? GOTE : SENTE;
    const king: Position = k.searchGyoku(enemy);
    const gs: number = king.suji;
    const gd: number = king.dan;
    // 相手玉が盤上にいなければ王手はない
    if (gs < 1 || gs > 9 || gd < 1 || gd > 9) return [];

    const list: Te[] = [];

    // 3. 開き王手のブロッカーを探す。
    // blockerDir[筋 * 10 + 段] に、相手玉から見たブロッカーの向き（0～7）を入れる。ブロッカーでなければ -1。
    const blockerDir: number[] = GenerateMoves.blockerDirWork;
    blockerDir.fill(-1);
    for (let direct: number = 0; direct <= 7; direct++) {
      const dSuji: number = Koma.diffSuji[direct];
      const dDan: number = Koma.diffDan[direct];
      // 相手玉から、その向きの飛び利きが来る側へたどる（isSquareAttackedと同じ向き）
      let suji: number = gs - dSuji;
      let dan: number = gd - dDan;
      let firstSuji: number = 0;
      let firstDan: number = 0;
      while (suji >= 1 && suji <= 9 && dan >= 1 && dan <= 9) {
        const koma: number = k.ban[suji][dan];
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
    const work: Te[] = GenerateMoves.checkMoveWork;
    for (let suji: number = 1; suji <= 9; suji++) {
      const column: number[] = k.ban[suji];
      for (let dan: number = 1; dan <= 9; dan++) {
        const koma: number = column[dan];
        if (!Koma.isSelf(teban, koma)) continue;
        const komashu: number = Koma.getKomashu(koma);
        const bDir: number = blockerDir[suji * 10 + dan];
        if (bDir < 0) {
          // ブロッカーでない駒は直接王手だけを見る。
          // 玉は直接王手をかけられない（相手玉に近づく手は自殺手）
          if (komashu === Koma.OU) continue;
          // 1マスずつ動く駒は、相手玉から遠ければどう動いても直接王手にならないので飛ばす
          if (!GenerateMoves.isSlider(komashu)) {
            const ds: number = suji - gs;
            const dd: number = dan - gd;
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
        const from: Position = new Position(suji, dan);
        this.generateOneKomaMoves(work, k, koma, from);
        this.generateOneKomaJumps(work, k, koma, from);
        for (let i: number = 0; i < work.length; i++) {
          const te: Te = work[i];
          const toSuji: number = te.to.suji;
          const toDan: number = te.to.dan;
          // 開き王手：ブロッカーが、相手玉からの線の上から外れる
          if (bDir >= 0 && !GenerateMoves.isOnRay(gs, gd, bDir, toSuji, toDan)) {
            list.push(te);
            continue;
          }
          // 直接王手：動かした後の駒（成る手なら成った駒）が、移動先から相手玉に利く
          if (komashu === Koma.OU) continue;
          const moved: number = te.promote ? koma | Koma.PROMOTE : koma;
          if (this.givesDirectCheck(k, moved, suji, dan, toSuji, toDan, gs, gd)) {
            list.push(te);
          }
        }
      }
    }

    // 1. 持ち駒を打つ王手
    const hand: number[] = teban === SENTE ? k.hand[0] : k.hand[1];
    // 駒を打つ手の移動元。全ての打つ手で共有する（書き換えは行わない）
    const dropFrom: Position = new Position(0, 0);
    for (let komashu: number = Koma.FU; komashu <= Koma.HI; komashu++) {
      if (hand[komashu] === 0) continue;
      const koma: number = teban | komashu;
      if (GenerateMoves.isSlider(komashu)) {
        // 香・角・飛：相手玉から飛び利きが来る側へ、空きマスが続く間すべて王手になる（玉の隣も含む）
        for (let direct: number = 0; direct <= 7; direct++) {
          if (!Koma.canJump(koma, direct)) continue;
          const dSuji: number = Koma.diffSuji[direct];
          const dDan: number = Koma.diffDan[direct];
          let suji: number = gs - dSuji;
          let dan: number = gd - dDan;
          while (suji >= 1 && suji <= 9 && dan >= 1 && dan <= 9 && k.ban[suji][dan] === Koma.EMPTY) {
            this.addCheckDrop(k, list, koma, dropFrom, suji, dan);
            suji -= dSuji;
            dan -= dDan;
          }
        }
      } else {
        // 歩・桂・銀・金：相手玉に1マスの利き（桂は桂馬飛び）が届くマスだけが王手になる
        for (let direct: number = 0; direct <= 11; direct++) {
          if (!Koma.canMove(koma, direct)) continue;
          const suji: number = gs - Koma.diffSuji[direct];
          const dan: number = gd - Koma.diffDan[direct];
          if (suji < 1 || suji > 9 || dan < 1 || dan > 9) continue;
          if (k.ban[suji][dan] !== Koma.EMPTY) continue;
          this.addCheckDrop(k, list, koma, dropFrom, suji, dan);
        }
      }
    }

    // 4. 候補にだけ、自殺手や王手放置の確認（局面を書き換える重い確認）を行う
    return this.removeSelfMate(k, list);
  }

  // generateCheckMovesの作業用。呼び出しのたびに配列を作らないよう使い回す
  private static readonly blockerDirWork: number[] = new Array(100).fill(-1);
  private static readonly checkMoveWork: Te[] = [];

  // 飛び利きを持つ駒種（香・角・飛・馬・竜）か。竜・馬は1マスの動きもあるが、
  // 距離による絞り込みでは飛び駒として扱えば漏れない
  private static isSlider(komashu: number): boolean {
    return komashu === Koma.KYO || komashu === Koma.KAK || komashu === Koma.HI ||
      komashu === Koma.UMA || komashu === Koma.RYU;
  }

  // 玉と移動先の位置の差（段の差+2）*5 +（筋の差+2）から、
  // 「移動先にいる駒がその向きに動くと玉のマスに届く」方向（0～11）を引く表。該当しなければ -1。
  // トランスパイル後のファイルではKomaクラスがこのクラスより後に定義されるため、
  // クラス定義の時点では作らず、最初に使うときに作る。
  private static offsetToDirectTable: number[] | null = null;
  private static offsetToDirect(index: number): number {
    if (GenerateMoves.offsetToDirectTable === null) {
      const table: number[] = new Array(25).fill(-1);
      for (let direct: number = 0; direct <= 11; direct++) {
        table[(Koma.diffDan[direct] + 2) * 5 + (Koma.diffSuji[direct] + 2)] = direct;
      }
      GenerateMoves.offsetToDirectTable = table;
    }
    return GenerateMoves.offsetToDirectTable[index];
  }

  /* (fromSuji, fromDan) から (toSuji, toDan) に動いた駒 moved（成った場合は成った後の駒）が、
    移動先から (gs, gd) の相手玉に利くか（直接王手になるか）を、局面を書き換えずに判定する。
    飛び利きの途中のマスは盤面で空きを確認するが、移動元のマスは空いているものとして扱う。 */
  static givesDirectCheck(k: Kyokumen, moved: number,
    fromSuji: number, fromDan: number, toSuji: number, toDan: number, gs: number, gd: number): boolean {
    const ds: number = gs - toSuji;
    const dd: number = gd - toDan;
    // 玉の隣のマス、または桂馬飛びの位置関係
    if (ds >= -2 && ds <= 2 && dd >= -2 && dd <= 2) {
      const direct: number = GenerateMoves.offsetToDirect((dd + 2) * 5 + (ds + 2));
      if (direct >= 0) {
        if (Koma.canMove(moved, direct)) return true;
        return direct <= 7 && Koma.canJump(moved, direct);
      }
    }
    // 同じ筋・段・斜めの線上で2マス以上離れている場合は、飛び利き
    const absS: number = ds < 0 ? -ds : ds;
    const absD: number = dd < 0 ? -dd : dd;
    if (!(ds === 0 || dd === 0 || absS === absD)) return false;
    const stepS: number = ds > 0 ? 1 : ds < 0 ? -1 : 0;
    const stepD: number = dd > 0 ? 1 : dd < 0 ? -1 : 0;
    const direct: number = GenerateMoves.offsetToDirect((stepD + 2) * 5 + (stepS + 2));
    if (!Koma.canJump(moved, direct)) return false;
    // 移動先と玉の間のマスが全て空いているか（移動元のマスは空きとみなす）
    let suji: number = toSuji + stepS;
    let dan: number = toDan + stepD;
    while (suji !== gs || dan !== gd) {
      if (k.ban[suji][dan] !== Koma.EMPTY && !(suji === fromSuji && dan === fromDan)) return false;
      suji += stepS;
      dan += stepD;
    }
    return true;
  }

  // (suji, dan) が、相手玉 (gs, gd) から向き direct の飛び利きが来る側への半直線上にあるか。
  // 開き王手の判定で、ブロッカーの移動先が線の上に残る（利きを塞いだまま）かどうかを見るのに使う。
  private static isOnRay(gs: number, gd: number, direct: number, suji: number, dan: number): boolean {
    const dSuji: number = Koma.diffSuji[direct];
    const dDan: number = Koma.diffDan[direct];
    // 玉から見た位置が、(-dSuji, -dDan) の正の倍数になっているか
    const ts: number = gs - suji;
    const td: number = gd - dan;
    const m: number = dSuji !== 0 ? ts / dSuji : td / dDan;
    return m > 0 && ts === m * dSuji && td === m * dDan;
  }

  // 王手になるマスへ持ち駒を打つ手を、打てる場合だけlistに加える。
  // 行き所のない駒、二歩、打ち歩詰めは除外する（generateLegalMovesと同じ条件）。
  private static addCheckDrop(k: Kyokumen, list: Te[], koma: number, dropFrom: Position, suji: number, dan: number): void {
    const komashu: number = Koma.getKomashu(koma);
    const teban: number = k.teban;
    if (komashu === Koma.FU || komashu === Koma.KYO) {
      if (teban === SENTE && dan === 1) return;
      if (teban === GOTE && dan === 9) return;
    }
    if (komashu === Koma.KEI) {
      if (teban === SENTE && dan <= 2) return;
      if (teban === GOTE && dan >= 8) return;
    }
    if (komashu === Koma.FU && this.isNifu(k, suji)) return;
    const te: Te = new Te(koma, dropFrom, new Position(suji, dan), false, Koma.EMPTY);
    if (komashu === Koma.FU && this.isUtifudume(k, te)) return;
    list.push(te);
  }

  // 盤上の特定の駒一つ分についての手を生成する
  // capturesOnlyがtrueの場合は、駒を取る手だけを生成する
  static generateOneKomaMoves(list: Te[], k: Kyokumen, koma: number, from: Position, capturesOnly: boolean = false): void {
    for (let direct: number = 0; direct <= 11; direct++) {
      if (Koma.canMove(koma, direct)) {
        // 移動先の筋と段。Positionは手を生成する時だけ作る
        const suji: number = from.suji + Koma.diffSuji[direct];
        const dan: number = from.dan + Koma.diffDan[direct];
        // 移動先は盤内か
        if (suji >= 1 && suji <= 9 && dan >= 1 && dan <= 9) {
          const target: number = k.ban[suji][dan];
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
  static generateOneKomaJumps(list: Te[], k: Kyokumen, koma: number, from: Position, capturesOnly: boolean = false): void {
    for (let direct: number = 0; direct <= 7; direct++) {
      if (Koma.canJump(koma, direct)) {
        const diffSuji: number = Koma.diffSuji[direct];
        const diffDan: number = Koma.diffDan[direct];
        // 飛び方向に一マスずつ動かしていく。
        // 毎回元の位置から数え直さず、前回のマスから一歩進める。
        let suji: number = from.suji + diffSuji;
        let dan: number = from.dan + diffDan;
        for(let i: number = 1; i < 9; i++) {
          // 盤の範囲を超えていればbreak
          if (suji < 1 || suji > 9 || dan < 1 || dan > 9) break;
          const target: number = k.ban[suji][dan];
          // 自分の駒でふさがっている場合もbreak
          if (Koma.isSelf(k.teban, target)) break;
          // 相手の駒がある場合、１歩目ならbreak、２歩目以降なら手を生成した上でbreak
          if (Koma.isEnemy(k.teban, target)) {
            if(i !== 1) {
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
  static isNifu(k: Kyokumen, suji: number): boolean {
    const fu: number = k.teban | Koma.FU;
    const column: number[] = k.ban[suji];
    for (let dan: number = 1; dan <= 9; dan++) {
      if (column[dan] === fu) return true;
    }
    return false;
  }

}
