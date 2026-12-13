class Te {
  koma: number;
  from: Position;
  to: Position;
  promote: boolean;
  capture: number;  // 取った駒の情報。先手後手成フラグごと保持する

  constructor(koma: number, from: Position, to: Position, promote: boolean, capture: number) {
    this.koma = koma;
    this.from = from;
    this.to = to;
    this.promote = promote;
    this.capture = capture;
  }

  // 投了を表す手を作る（駒種0、移動元・移動先とも0）
  static toryo(): Te {
    return new Te(0, new Position(0, 0), new Position(0, 0), false, Koma.EMPTY);
  }

  // 投了を表す手か
  isToryo(): boolean {
    return this.koma === 0 && this.from.suji === 0 && this.to.suji === 0;
  }

  equals(te: Te): boolean {
    return (te.koma === this.koma && te.from.suji === this.from.suji &&
      te.from.dan === this.from.dan && te.to.suji === this.to.suji &&
      te.to.dan === this.to.dan && te.promote === this.promote);
  }

  // 引数としてTeの配列を受け取り、その配列に自身が含まれるかチェック
  contains(list: Te[]): boolean {
    for(let i: number = 0; i < list.length; i++) {
      if(this.equals(list[i])) return true;
    }
    return false;
  }

  clone(): Te {
    return new Te(this.koma, this.from, this.to, this.promote, this.capture);
  }

  // 手の文字列化
  toString(): string {
    if (this.isToryo()) return '投了';
    return sujiStr[this.to.suji] + danStr[this.to.dan] + Koma.toString(this.koma)
      + (this.promote ? '成' : '') + (this.from.suji === 0 ? '打    ' : `(${sujiStr[this.from.suji] + danStr[this.from.dan]})`)
      + (this.promote ? '' : '  ');
  }
}