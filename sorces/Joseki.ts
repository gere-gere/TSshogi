/* 定跡（序盤の駒組みの計画）を扱うクラス

  戦法ごとに「自分がやりたい手を順番に並べたリスト（計画リスト）」だけを持つ。
  相手の応手を含む定跡手順（局面ハッシュ表）は、応手の分岐が多すぎて
  軽量ライブラリでは現実的でないため、持たない（廃止または、ずっと後回し）。

  ・手はUSI形式で書く（例：７六歩は "7g7f"、成りは末尾に "+"、打つ手は "P*5e"）。
    筋は数字、段は a～i（a が一段目、i が九段目）。
  ・先手用と後手用は別々の計画として、実際の盤の座標で書く（盤を回して流用はしない）。
  ・計画リストは相手の手を含まない。相手が何を指しても、
    リストのうち「今指せる最初の手」を優先して指していく。

  注意：TypeScriptの outFile ではファイルがアルファベット順に連結されるため、
  このファイルは Koma.ts や Kyokumen.ts より先に読み込まれる。
  そのため、static な初期値の中で Koma などの他クラスを参照してはいけない
  （参照はメソッドの中だけで行う）。 */

// 1つの戦法の計画
interface JosekiPlan {
  // 戦法を識別するID
  id: string;
  // 表示用の名前
  name: string;
  // どちらの手番で使う計画か
  side: 'sente' | 'gote';
  // やりたい手の順序つきリスト（USI形式、実際の盤の座標）
  plan: string[];
}

class Joseki {
  // 戦法の一覧
  // ※矢倉棒銀（先手）は動作確認用の仮データ。正式な手順は後で差し替える
  static readonly PLANS: JosekiPlan[] = [
    {
      id: 'yagura-bougin',
      name: '矢倉棒銀',
      side: 'sente',
      plan: [
        '7g7f', // ７六歩
        '6g6f', // ６六歩（先に角道を止める。６八銀を先にすると、角交換されたときに８八の角に紐がない）
        '7i6h', // ６八銀
        '5g5f', // ５六歩
        '2g2f', // ２六歩
        '4i5h', // ５八金右
        '6i7h', // ７八金
        '5i6i', // ６九玉
        '5h6g', // ６七金右
        '6h7g', // ７七銀
        '8h7i', // ７九角
        '7i6h', // ６八角
        '6i7i', // ７九玉
        '7i8h', // ８八玉
        '2f2e', // ２五歩
        '3i3h', // ３八銀
        '3h2g', // ２七銀
        '2g2f', // ２六銀
        '1g1f', // １六歩
        '2f1e'  // １五銀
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

  /* 計画リストを、指定した手番の「期待する手（Te）」の配列に変換する。
    与えられた局面のコピーの上で、自分の手だけを順に指して再生し、
    各手で動かす駒の種類を確定させる。
    （照合のときに「その場所に期待した駒があるか」を確かめるため。
    これがないと、例えば銀が動いた後のマスに玉が来たとき、
    銀の手のつもりが玉の手と一致してしまう）
    途中で再生できない手があれば、そこで打ち切る。 */
  static buildPlanMoves(plan: JosekiPlan, k: Kyokumen, teban: number): Te[] {
    const work: Kyokumen = k.clone();
    const result: Te[] = [];
    for (let i: number = 0; i < plan.plan.length; i++) {
      const p = Joseki.parseUsi(plan.plan[i]);
      if (p === null) {
        console.log(`（定跡データの書式エラー：${plan.name} の ${i + 1} 手目 "${plan.plan[i]}"）`);
        break;
      }
      let koma: number;
      if (p.drop !== 0) {
        koma = teban | p.drop;
      } else {
        koma = work.getKomaData(p.from);
        if (!Koma.isSelf(teban, koma)) {
          console.log(`（定跡データの再生エラー：${plan.name} の ${i + 1} 手目 "${plan.plan[i]}" の移動元に自分の駒がない）`);
          break;
        }
      }
      const te: Te = new Te(koma, p.from, p.to, p.promote, work.getKomaData(p.to));
      result.push(te);
      work.move(te);
    }
    return result;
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
