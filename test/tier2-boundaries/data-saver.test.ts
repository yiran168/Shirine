import { test,expect } from "bun:test";
import { saveData } from "../../client/src/utils/data-saver";

test("manual network policy is independent from animation preferences and overrides connection hints",()=>{
  for (const connection of [{saveData:true},{effectiveType:"slow-2g"},{effectiveType:"2g"}]) {
    expect(saveData("auto",connection)).toBe(true);
    expect(saveData("normal",connection)).toBe(false);
  }
  expect(saveData("auto",{})).toBe(false);
  expect(saveData("save",{saveData:false,effectiveType:"4g"})).toBe(true);
});
