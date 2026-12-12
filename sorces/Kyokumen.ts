class Kyokumen {
  ban: number[][];
  hand: number[][];  //先手後手の持駒の配列が入る
  teban: number = SENTE;
  // 玉の位置をプロパティとして保持する。初期値は絶対に利きの届かない盤外。
  kingS: Position = new Position(-2, -2);
  kingG: Position = new Position(-2, -2);
  // 局面ハッシュ（盤上の駒と持駒の分。手番は含まず、keyHi/keyLoで加味する）。
  // 64bitを32bitずつに分けて保持する。putKomaやmove/backで差分更新される。
  // 盤面や持駒を直接書き換えた場合は、initHashで再計算すること。
  hashHi: number = 0;
  hashLo: number = 0;
  // 対局開始から指された手数（初期局面は0。次に指す手は tesu + 1 手目）。
  // moveで1増え、backで1減る。局面ハッシュには含めない。
  // 途中局面から対局を始める場合は、その局面までの手数をここに設定すること。
  tesu: number = 0;

  constructor() {
    this.ban = Array(11);
    for (let i = 0; i < 11; i++) {
      this.ban[i] = new Array(11).fill(0);
    }
    this.hand = Array(2);
    // インデックス1から順に歩、香、桂・・・飛を意味し、その枚数が格納される
    // インデックス0（EMPTY）は欠番であり、未使用
    this.hand[0] = Array(8).fill(0);  //先手の持駒
    this.hand[1] = Array(8).fill(0);  //後手の持駒
  }

  clone(): Kyokumen {
    const k: Kyokumen = new Kyokumen();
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
  initHash(): void {
    let hi: number = 0;
    let lo: number = 0;
    for (let suji = 1; suji <= 9; suji++) {
      for (let dan = 1; dan <= 9; dan++) {
        const koma: number = this.ban[suji][dan];
        if (koma === Koma.EMPTY) continue;
        const idx: number = koma * Zobrist.SQUARES + (suji - 1) * 9 + (dan - 1);
        hi ^= Zobrist.boardHi[idx];
        lo ^= Zobrist.boardLo[idx];
      }
    }
    for (let side = 0; side < 2; side++) {
      for (let koma = Koma.FU; koma <= Koma.HI; koma++) {
        const idx: number = (side * 8 + koma) * Zobrist.HAND_MAX + this.hand[side][koma];
        hi ^= Zobrist.handHi[idx];
        lo ^= Zobrist.handLo[idx];
      }
    }
    this.hashHi = hi;
    this.hashLo = lo;
  }

  // 手番を加味した局面のキー（上位32bit）。置換表や千日手判定ではこちらを使う。
  // 手番は外部から直接書き換えられるため、ここで加味する。
  keyHi(): number {
    return this.teban === GOTE ? this.hashHi ^ Zobrist.tebanHi : this.hashHi;
  }

  // 手番を加味した局面のキー（下位32bit）
  keyLo(): number {
    return this.teban === GOTE ? this.hashLo ^ Zobrist.tebanLo : this.hashLo;
  }

  equals(k: Kyokumen): boolean {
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
  getKomaData(p: Position): number {
    return this.getKoma(p.suji, p.dan);
  }

  // 盤上の特定地点の駒情報の取得（筋と段を数値で渡す版。Positionの生成が不要）
  getKoma(suji: number, dan: number): number {
    if (suji < 1 || suji > 9 || dan < 1 || dan > 9) return Koma.WALL;
    return this.ban[suji][dan];
  }

  // 指定位置に駒を置く（局面ハッシュも差分更新する）
  putKoma(p: Position, koma: number): void {
    const sq: number = (p.suji - 1) * 9 + (p.dan - 1);
    const old: number = this.ban[p.suji][p.dan];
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
  changeHand(side: number, koma: number, delta: number): void {
    const old: number = this.hand[side][koma];
    const now: number = old + delta;
    this.hand[side][koma] = now;
    // 駒種0（王など、本来は持駒にならないもの）はハッシュに含めない
    if (koma >= Koma.FU && koma <= Koma.HI) {
      const base: number = (side * 8 + koma) * Zobrist.HAND_MAX;
      this.hashHi ^= Zobrist.handHi[base + old] ^ Zobrist.handHi[base + now];
      this.hashLo ^= Zobrist.handLo[base + old] ^ Zobrist.handLo[base + now];
    }
  }

  // 与えられた手で一手すすめてみる
  // 自身の駒を取るような手は渡されないことが保証されている
  //（このメソッド内ではその判定はしない）
  move(te: Te): void {
    // 駒を取る手であればその駒を持駒にする
    if (te.capture !== Koma.EMPTY) {
      const koma: number = te.capture & 0x07;  // 成フラグや先手後手フラグをクリア
      if (Koma.isSente(te.capture)) {
        this.changeHand(1, koma, 1);
      } else {
        this.changeHand(0, koma, 1);
      }
    }

    // 持駒を打つ手だった場合はその持駒を減らす
    if (te.from.suji === 0) {
      const koma: number = te.koma & 0x07;
      if (Koma.isSente(te.koma)) {
        this.changeHand(0, koma, -1);
      } else {
        this.changeHand(1, koma, -1);
      }
    } else {  //盤上の駒だった場合は元の位置をEMPTYに
      this.putKoma(te.from, Koma.EMPTY);
    }

    // 駒を移動先に進める
    const koma = te.promote ? te.koma | Koma.PROMOTE : te.koma;
    this.putKoma(te.to, koma);

    // 玉の位置を更新
    if(te.koma === Koma.SOU) {
      this.kingS = te.to;
    } else if(te.koma === Koma.GOU) {
      this.kingG = te.to;
    }

    this.tesu++;
  }

  // 手を一手巻き戻す（moveの逆）
  back(te: Te): void {
    // 取った駒を元に戻す（取ってないならEMPTYに戻す）
    this.putKoma(te.to, te.capture);

    // 取った駒があった場合、戻した持駒を減らす
    if(te.capture !== Koma.EMPTY) {
      const koma: number = te.capture & 0x07;
      // 持駒を減らす
      if(Koma.isSente(te.capture)) {
        this.changeHand(1, koma, -1);
      } else {
        this.changeHand(0, koma, -1);
      }
    }

    // 打ち駒だった場合、持駒に戻す
    if(te.from.suji === 0) {
      const koma: number = te.koma & 0x07;
      if(Koma.isSente(te.koma)) {
        this.changeHand(0, koma, 1);
      } else {
        this.changeHand(1, koma, 1);
      }
    // 打駒でなかった場合、元の位置に戻す
    } else {
      this.putKoma(te.from, te.koma);
    }

    // 玉であった場合は玉の位置情報を戻す
    if(te.koma === Koma.SOU) {
      this.kingS = te.from;
    } else if(te.koma === Koma.GOU) {
      this.kingG = te.from;
    }

    this.tesu--;
  }

  // 玉の位置を再探索し設定
  researchGyoku(): void {
    this.kingS.change(-2, -2);
    this.kingG.change(-2, -2);
    for (let suji = 1; suji <= 9; suji++) {
      for (let dan = 1; dan <= 9; dan++) {
        if (this.ban[suji][dan] === Koma.SOU) {
          this.kingS.change(suji, dan);
        } else if(this.ban[suji][dan] === Koma.GOU) {
          this.kingG.change(suji, dan);
        }
      }
    }
  }

  // 玉位置を取得
  searchGyoku(teban: number) {
    return teban === SENTE ? this.kingS : this.kingG;
  }

  // ここよりファイル入出力
  // CSA形式の棋譜ファイル文字列
  static readonly csaKomaTbl: string[] = [
    "   ", "FU", "KY", "KE", "GI", "KI", "KA", "HI",
    "OU", "TO", "NY", "NK", "NG", "", "UM", "RY",
    "", "+FU", "+KY", "+KE", "+GI", "+KI", "+KA", "+HI",
    "+OU", "+TO", "+NY", "+NK", "+NG", "", "+UM", "+RY",
    "", "-FU", "-KY", "-KE", "-GI", "-KI", "-KA", "-HI",
    "-OU", "-TO", "-NY", "-NK", "-NG", "", "-UM", "-RY"
  ];

  // 棋譜（文字列の配列へ変換済）を受け取り局面に反映させる
  readCsaKifu(csaKifu: string[]): void {
    // 駒箱に入っている残り駒
    const restKoma: number[] = Array(8).fill(0);
    // 最初は玉以外全部、駒箱に入ってる
    restKoma[Koma.FU] = 18;
    restKoma[Koma.KYO] = 4;
    restKoma[Koma.KEI] = 4;
    restKoma[Koma.GIN] = 4;
    restKoma[Koma.KIN] = 4;
    restKoma[Koma.KAK] = 2;
    restKoma[Koma.HI] = 2;

    // 盤面を初期化
    for (let suji: number = 1; suji <= 9; suji++) {
      for (let dan: number = 1; dan <= 9; dan++) {
        this.ban[suji][dan] = Koma.EMPTY;
      }
    }

    // 棋譜読み込みと解析
    // 棋譜構造についてはCSA棋譜形式のプロトコル熟読のこと
    // 現時点では開始局面の生成にのみ対応している
    for (let i: number = 0; i < csaKifu.length; i++) {
      const line: string = csaKifu[i];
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
        for (let koma: number = Koma.FU; koma <= Koma.HI; koma++) {
          restKoma[koma] = 0;
        }
        continue;
      }

      // 余った持駒を一括で一方の持駒とする'P+00AL','P-00AL'、
      // また、駒別単独表現にも対応する
      if (line.startsWith('P+') || line.startsWith('P-')) {
        let flag: number;
        line.startsWith('P+') ? flag = 0 : flag = 1;
        if (line === 'P+00AL' || line === 'P-00AL') {
          // 残りの駒を全てflag側の持駒に移す
          for (let koma: number = Koma.FU; koma <= Koma.HI; koma++) {
            this.hand[flag][koma] = restKoma[koma];
          }
        } else {
          // 棋譜文字列から駒情報を抜き取る
          for (let j: number = 0; j <= line.length - 6; j += 4) {
            const sujiDanStr: string = line.substr(j + 2, 2);
            const komaStr: string = line.substr(j + 4, 2);
            let koma: number = Kyokumen.csaKomaTbl.indexOf(komaStr);
            // 00なら持駒へ
            if (sujiDanStr === '00') {
              this.hand[flag][koma & 0x07]++;
            } else {
              // それ以外は筋と段を解析の上、盤上へ
              const suji: number = parseInt(sujiDanStr.substr(0, 1));
              const dan: number = parseInt(sujiDanStr.substr(1, 1));
              this.ban[suji][dan] = koma | (flag === 0 ? SENTE : GOTE);
            }
            restKoma[koma & 0x07]--;  // 駒箱から減らす
          }
        }
        continue;
      }

      // 一括表現による盤面への駒の配置
      if (line.startsWith('P')) {
        const dan: number = parseInt(line.substr(1, 1));
        if (Number.isNaN(dan)) throw 'dan is not a number.';  // 棋譜に変な値が入っていたら一応エラー投げとく
        for (let suji: number = 1; suji <= 9; suji++) {
          // 将棋の筋は右から始まるので逆に読んでいく
          const komaStr: string = line.substr(2 + (9 - suji) * 3, 3);
          let koma: number = Kyokumen.csaKomaTbl.indexOf(komaStr);
          if (koma === -1) {
            koma = Koma.EMPTY;  // 該当する駒がない＞EMPTY
          } else {
            restKoma[koma & 0x07]--;  // 駒箱から減らす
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
  toString(): string {
    let s: string = '';
    for (let koma: number = Koma.FU; koma <= Koma.HI; koma++) {
      for (let i: number = 0; i < this.hand[1][koma]; i++) {
        s += Koma.toString(koma);
      }
    }
    s += '\n';
    // 盤面表示
    s += '  9   8   7   6   5   4   3   2   1\n';
    s += '+---+---+---+---+---+---+---+---+---+\n';
    for (let dan: number = 1; dan <= 9; dan++) {
      for (let suji: number = 9; suji >= 1; suji--) {
        s += '|';
        s += Koma.toBanString(this.ban[suji][dan]);
      }
      s += '|' + danStr[dan] + '\n';
      s += '+---+---+---+---+---+---+---+---+---+\n';
    }
    for (let koma: number = Koma.FU; koma <= Koma.HI; koma++) {
      for (let i: number = 0; i < this.hand[0][koma]; i++) {
        s += Koma.toString(koma);
      }
    }
    s += '\n';
    return s;
  }

  // 局面評価のための駒の価値
  static komaValue: number[] = [
    0, 100, 290, 370, 480, 580, 900, 1070,   // 先手後手どちらでもない空～飛まで
    10000, 580, 580, 580, 580, 0, 1200, 1400,    // 先手後手どちらでもない王～成駒～竜まで
    0, 100, 290, 370, 480, 580, 900, 1070,    // 無、先手の歩～飛
    10000, 580, 580, 580, 580, 0, 1200, 1400,    // 先手の王～成駒～竜
    0, -100, -290, -370, -480, -580, -900, -1070,   // 無、後手の歩～飛
    -10000, -580, -580, -580, -580, 0, -1200, -1400   // 後手の王～成駒～竜
  ];

  // 飛・角・竜・馬の利き（飛び利きの空きマス）1マスあたりの加点
  static readonly SLIDE_MOVE_VALUE: number = 2;
  // 飛び方向（筋の増分, 段の増分）。飛・竜は縦横、角・馬は斜め
  private static readonly ROOK_DIRS: number[][] = [[0, -1], [0, 1], [-1, 0], [1, 0]];
  private static readonly BISHOP_DIRS: number[][] = [[-1, -1], [1, -1], [-1, 1], [1, 1]];

  // (suji, dan)にある飛び駒が、各方向に進める空きマスの数を返す。
  // 駒（敵味方とも）に当たったらその手前まで。盤の端でも止まる。
  private countSlideSquares(suji: number, dan: number, dirs: number[][]): number {
    let count: number = 0;
    for(let i: number = 0; i < dirs.length; i++) {
      const dSuji: number = dirs[i][0];
      const dDan: number = dirs[i][1];
      let s: number = suji + dSuji;
      let d: number = dan + dDan;
      while(s >= 1 && s <= 9 && d >= 1 && d <= 9 && this.ban[s][d] === Koma.EMPTY) {
        count++;
        s += dSuji;
        d += dDan;
      }
    }
    return count;
  }

  // 玉の守りの評価。玉の周り8マスにいる味方駒を、駒種ごとの点数で合計する。
  // 金・馬・成駒（と金、成香、成桂、成銀）は5点、銀・竜は4点、その他（歩、香、桂、飛、角）は1点。
  // 添字は駒種（getKomashuの値）。玉は自分の隣にはいないので0。
  private static readonly GUARD_POINTS: number[] = [
    0, 1, 1, 1, 4, 5, 1, 1,    // 空、歩、香、桂、銀、金、角、飛
    0, 5, 5, 5, 5, 0, 5, 4     // 玉、と金、成香、成桂、成銀、（未使用）、馬、竜
  ];
  // 守りの点数の上限。守りの基本形である金2枚＋銀1枚（5+5+4）の合計
  static readonly KING_GUARD_MAX: number = 14;
  // 守りの点数1単位あたりの評価値
  static readonly KING_GUARD_UNIT: number = 3;

  // 玉の周り8マスにいる、手番側（teban）の駒による守りの点数を返す（上限あり）
  private guardPoints(king: Position, teban: number): number {
    let sum: number = 0;
    for(let dSuji: number = -1; dSuji <= 1; dSuji++) {
      for(let dDan: number = -1; dDan <= 1; dDan++) {
        if(dSuji === 0 && dDan === 0) continue;
        const suji: number = king.suji + dSuji;
        const dan: number = king.dan + dDan;
        if(suji < 1 || suji > 9 || dan < 1 || dan > 9) continue;
        const koma: number = this.ban[suji][dan];
        if(!Koma.isSelf(teban, koma)) continue;
        sum += Kyokumen.GUARD_POINTS[koma & 0x0f];
      }
    }
    return sum < Kyokumen.KING_GUARD_MAX ? sum : Kyokumen.KING_GUARD_MAX;
  }

  // 相手玉の周りのマスへの利きの評価。利きのあるマス1つあたりの評価値。
  // 玉の退路を塞いでいることを評価するので、同じマスに複数の利きがあっても1マスとして数える。
  static readonly KING_ATTACK_UNIT: number = 10;

  // 評価関数の盤面走査のついでに集める、飛び駒（香・角・飛・馬・竜）の位置。
  // 添字0が先手、1が後手。成香は飛び駒ではないので含めない。
  // 片側の飛び駒は最大で香4＋角系2＋飛系2の8枚。評価のたびに配列を作らないよう使い回す。
  private static readonly sliderSuji: number[][] = [new Array(8).fill(0), new Array(8).fill(0)];
  private static readonly sliderDan: number[][] = [new Array(8).fill(0), new Array(8).fill(0)];
  private static readonly sliderCount: number[] = [0, 0];

  // 筋・段の増分（それぞれ-1, 0, 1）から、Koma.diffSuji / diffDan の方向番号（0～7）を引く表。
  // 添字は (段の増分+1)*3 + (筋の増分+1)。増分が両方0の場所は使わない。
  private static readonly DIRECTION_INDEX: number[] = (() => {
    const table: number[] = new Array(9).fill(-1);
    for(let direct: number = 0; direct <= 7; direct++) {
      table[(Koma.diffDan[direct] + 1) * 3 + (Koma.diffSuji[direct] + 1)] = direct;
    }
    return table;
  })();

  // kingの位置にいる玉の周り8マス（盤内のみ）のうち、attacker側の駒の利きがあるマスの数を返す。
  // GenerateMoves.isSquareAttackedで8マスを1つずつ調べるのと同じ結果になるが、
  // マスごとに周りを調べ直す代わりに、攻める側の駒を起点に「どのマスに利いているか」を印付けして軽くしている。
  // 飛び駒の位置（sliderSuji等）が集めてあることが前提なので、evaluateの盤面走査の後に呼ぶこと。
  private attackedSquares(king: Position, attacker: number): number {
    const kSuji: number = king.suji;
    const kDan: number = king.dan;
    if(kSuji < 1 || kSuji > 9 || kDan < 1 || kDan > 9) return 0;
    const defenderGyoku: number = (attacker === SENTE ? GOTE : SENTE) + Koma.OU;
    // 利きのあるマスの印。玉から見た位置 (段の差+1)*3 + (筋の差+1) 番目のビットを立てる（中央の4番は玉自身）
    let mark: number = 0;

    // (1) 1マスだけ動く利き（桂馬飛びを含む）。
    // 玉の周り8マスに届きうるのは、玉から筋±2・段±3の範囲にいる駒だけなので、その範囲だけ調べる。
    const sujiMin: number = kSuji - 2 < 1 ? 1 : kSuji - 2;
    const sujiMax: number = kSuji + 2 > 9 ? 9 : kSuji + 2;
    const danMin: number = kDan - 3 < 1 ? 1 : kDan - 3;
    const danMax: number = kDan + 3 > 9 ? 9 : kDan + 3;
    for(let suji: number = sujiMin; suji <= sujiMax; suji++) {
      for(let dan: number = danMin; dan <= danMax; dan++) {
        const koma: number = this.ban[suji][dan];
        if((koma & attacker) === 0) continue;
        for(let direct: number = 0; direct <= 11; direct++) {
          const toSuji: number = suji + Koma.diffSuji[direct];
          const toDan: number = dan + Koma.diffDan[direct];
          // 盤外のマスは数えない（玉が盤の端にいる場合）
          if(toSuji < 1 || toSuji > 9 || toDan < 1 || toDan > 9) continue;
          const ds: number = toSuji - kSuji;
          const dd: number = toDan - kDan;
          if(ds < -1 || ds > 1 || dd < -1 || dd > 1 || (ds === 0 && dd === 0)) continue;
          const bit: number = 1 << ((dd + 1) * 3 + (ds + 1));
          if((mark & bit) !== 0) continue;
          if(Koma.canMove(koma, direct)) mark |= bit;
        }
      }
    }

    // (2) 飛び利き。集めておいた飛び駒ごとに、まだ印のない周りのマスと同じ線上にあって間に駒がないかを調べる。
    // 守る側の玉はさえぎる駒として扱わない（玉の向こう側のマスへの利きも、退路を塞いでいると見なす）。
    const side: number = attacker === SENTE ? 0 : 1;
    const count: number = Kyokumen.sliderCount[side];
    for(let i: number = 0; i < count; i++) {
      const fromSuji: number = Kyokumen.sliderSuji[side][i];
      const fromDan: number = Kyokumen.sliderDan[side][i];
      const slider: number = this.ban[fromSuji][fromDan];
      for(let dd: number = -1; dd <= 1; dd++) {
        for(let ds: number = -1; ds <= 1; ds++) {
          if(ds === 0 && dd === 0) continue;
          const bit: number = 1 << ((dd + 1) * 3 + (ds + 1));
          if((mark & bit) !== 0) continue;
          const suji: number = kSuji + ds;
          const dan: number = kDan + dd;
          if(suji < 1 || suji > 9 || dan < 1 || dan > 9) continue;
          const toSuji: number = suji - fromSuji;
          const toDan: number = dan - fromDan;
          // 同じ筋・同じ段・同じ斜めのいずれでもなければ届かない
          if(toSuji === 0 && toDan === 0) continue;
          if(toSuji !== 0 && toDan !== 0 && toSuji !== toDan && toSuji !== -toDan) continue;
          const stepSuji: number = toSuji > 0 ? 1 : toSuji < 0 ? -1 : 0;
          const stepDan: number = toDan > 0 ? 1 : toDan < 0 ? -1 : 0;
          // 飛び駒から見てそのマスへ向かう方向に、その駒が飛べるか（角は縦横に、香は後ろに飛べないなど）
          if(!Koma.canJump(slider, Kyokumen.DIRECTION_INDEX[(stepDan + 1) * 3 + (stepSuji + 1)])) continue;
          // 間のマスがすべて空き（または守る側の玉）か
          let s: number = fromSuji + stepSuji;
          let d: number = fromDan + stepDan;
          while(s !== suji || d !== dan) {
            const koma: number = this.ban[s][d];
            if(koma !== Koma.EMPTY && koma !== defenderGyoku) break;
            s += stepSuji;
            d += stepDan;
          }
          if(s === suji && d === dan) mark |= bit;
        }
      }
    }

    // 立っているビットの数を数える
    let n: number = 0;
    while(mark !== 0) {
      mark &= mark - 1;
      n++;
    }
    return n;
  }

  // 局面評価関数。駒の価値の総和に、飛・角・竜・馬の利きの加点と、
  // 玉の守りの加点、相手玉の周りへの利きの加点を加えたもの。
  // 評価方法を発展させる際はここに各基準を追記していく
  evaluate(): number {
    let eva: number = 0;
    Kyokumen.sliderCount[0] = 0;
    Kyokumen.sliderCount[1] = 0;
    // 盤上の駒の価値を全て加算
    for(let suji: number = 1; suji <= 9; suji++) {
      for(let dan: number = 1; dan <= 9; dan++) {
        const koma: number = this.ban[suji][dan];
        // 位置による価値調整用の係数
        let coefficient = 1;
        // 下段の香車に力有り
        if(koma === Koma.SKY) {
          coefficient = 0.91 + dan * 0.01;
        } else if(koma === Koma.GKY) {
          coefficient = 1.01 - dan * 0.01;
        }
        // 桂馬の高跳び歩の餌食
        if(koma === Koma.SKE) {
          coefficient = 0.991 + dan * 0.001;
        } else if(koma === Koma.GKE) {
          coefficient = 1.001 - dan * 0.001;
        }
        eva += Kyokumen.komaValue[koma] * coefficient;
        // 飛・角・竜・馬は、飛び利きの空きマス数に応じて加点（後手は減点）
        const komashu: number = koma & 0x0f;
        // 飛び駒の位置を控えておく（相手玉の周りへの利きの評価で使う）
        if(komashu === Koma.KYO || komashu === Koma.KAK || komashu === Koma.HI ||
           komashu === Koma.UMA || komashu === Koma.RYU) {
          const side: number = (koma & SENTE) !== 0 ? 0 : 1;
          const n: number = Kyokumen.sliderCount[side];
          Kyokumen.sliderSuji[side][n] = suji;
          Kyokumen.sliderDan[side][n] = dan;
          Kyokumen.sliderCount[side] = n + 1;
        }
        if(komashu === Koma.HI || komashu === Koma.RYU) {
          const sign: number = (koma & SENTE) !== 0 ? 1 : -1;
          eva += sign * Kyokumen.SLIDE_MOVE_VALUE * this.countSlideSquares(suji, dan, Kyokumen.ROOK_DIRS);
        } else if(komashu === Koma.KAK || komashu === Koma.UMA) {
          const sign: number = (koma & SENTE) !== 0 ? 1 : -1;
          eva += sign * Kyokumen.SLIDE_MOVE_VALUE * this.countSlideSquares(suji, dan, Kyokumen.BISHOP_DIRS);
        }
      }
    }
    // 持駒の価値を全て加算
    for(let teban: number = 0; teban < 2; teban++) {
      for(let koma: number = 1; koma < 8; koma++) {
        const sign: number = teban === 0 ? 1 : -1;
        // 歩は枚数が増える毎に価値が目減りする。一枚目（歩切れでない）は少し価値が上がる。
        const coefficient: number = koma !== Koma.FU ? 1 : 1.05 - this.hand[teban][1] * 0.03;
        eva += this.hand[teban][koma] * Kyokumen.komaValue[koma] * coefficient * sign;
      }
    }
    // 玉の守り。先手の守りは加点、後手の守りは減点
    eva += Kyokumen.KING_GUARD_UNIT *
      (this.guardPoints(this.kingS, SENTE) - this.guardPoints(this.kingG, GOTE));
    // 相手玉の周りへの利き。先手が後手玉の周りに利かせていれば加点、後手が先手玉の周りに利かせていれば減点
    eva += Kyokumen.KING_ATTACK_UNIT *
      (this.attackedSquares(this.kingG, SENTE) - this.attackedSquares(this.kingS, GOTE));
    return eva;
  }

}