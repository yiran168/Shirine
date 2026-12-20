import { existsSync, readdirSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import path from "node:path";
import { checkWorkerFiles } from "./cloudflare-sizes.mjs";
import { checkMigration } from "./d1-statement-check.mjs";

const root=path.resolve(import.meta.dirname,"../server");
export function serverReport(dir=path.join(root,"dist")) {
  // The generated Wrangler readme and sourcemaps are not upload modules.
  if (!existsSync(path.join(dir,"index.js"))) throw new Error("Build the API Worker before checking its size");
  const files=readdirSync(dir,{recursive:true,withFileTypes:true})
    .filter(entry=>entry.isFile() && entry.name!=="README.md")
    .map(entry=>path.join(entry.parentPath,entry.name));
  const {modules,workerBytes}=checkWorkerFiles(files);
  const sqlDir=path.join(root,"src/db");
  const migrations=path.join(sqlDir,"migrations");
  const schema=[path.join(sqlDir,"schema.sql"),...readdirSync(migrations).filter(f=>f.endsWith(".sql")).map(f=>path.join(migrations,f))];
  const statements=schema.reduce((sum,file)=>sum+checkMigration(readFileSync(file,"utf8")),0);
  return { workerBytes, moduleCount:modules.length, migrationStatements:statements,
    gzipBytes:modules.reduce((sum,file)=>sum+gzipSync(readFileSync(file)).length,0) };
}

if (import.meta.main) console.log(JSON.stringify(serverReport(),null,2));
