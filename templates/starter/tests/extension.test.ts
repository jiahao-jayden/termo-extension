/// <reference path="../termo.d.ts" />
import { getCount, incrementCount } from "../src/state";

const before = getCount();
const after = incrementCount();
if (after !== before + 1) {
  throw new Error(`Expected counter to increment from ${before} to ${before + 1}, got ${after}`);
}
