import { expect, test } from "bun:test";
import { editMarkdownTable, insertMarkdownTable, locateTable, validSize } from "../../client/src/utils/writing-table";

const sample = [
  "# Storm", "", "| Name | Sample | More |", "| :--- | ---: | --- |",
  "| [Link](https://example.com) | \x60const x\x60 | a \\| b |",
  "| y | x | z |", "", "after"
].join("\n");

test("moving table columns and rows preserves links, inline code, delimiters and cell alignment", () => {
  for (const source of [sample,sample.replaceAll("\n","\r\n")]) {
    const where = source.indexOf("const");
    expect(locateTable(source,where)).toMatchObject({row:1,column:1,rows:3,columns:3});
    for (const action of ["columnBefore","columnAfter","rowBefore","rowAfter"] as const){
      const result = editMarkdownTable(source,where,action)!;
      expect(result.text).toContain("[Link](https://example.com)");
      expect(result.text).toContain("\x60const x\x60");
      expect(result.text).toContain("a \\| b");
      expect(result.text).toContain("---:");
      const revert = editMarkdownTable(result.text,result.caret,action.startsWith("row")?"deleteRow":"deleteColumn")!;
      expect(revert.text).toBe(source);
    }
    const deleted=editMarkdownTable(source,source.indexOf("Name"),"deleteRow")!;
    expect(locateTable(deleted.text,deleted.caret)).toMatchObject({row:0,column:0,rows:2,columns:3});
    expect(deleted.text).toContain("| :--- | ---: | --- |");
  }
});

test("the dimension picker preserves surrounding content and last-column guard",()=>{
  expect(validSize(31,12)).toBe(false);
  expect(validSize(2,1.1)).toBe(false);
  const result=insertMarkdownTable("left right",4,{rows:5,columns:4})!;
  expect(result.text.startsWith("left\n\n|")).toBe(true);
  expect(result.text.endsWith("\n\n right")).toBe(true);
  expect(locateTable(result.text,result.caret)).toMatchObject({column:0,row:0,rows:5,columns:4});
  const single=insertMarkdownTable("",0,{rows:2,columns:1})!;
  expect(editMarkdownTable(single.text,single.caret,"deleteColumn")).toBeUndefined();
  expect(editMarkdownTable(single.text,single.caret,"removeTable")!.text.trim()).toBe("");
});

test("ignore incomplete tables, nested blocks, ragged rows and code samples",()=>{
  for(const source of ["~~~md\n"+sample+"\n~~~","> |A|B|\n> |---|---|\n> |a|b|","| A | B |\n|---|---|\n| a |","|A|B|"]){
    expect(locateTable(source,source.lastIndexOf("|"))).toBeNull();
  }
});
