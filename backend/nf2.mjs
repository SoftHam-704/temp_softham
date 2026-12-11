import fs from "fs"; import pg from "pg";
const env=Object.fromEntries(fs.readFileSync(".env","utf8").split(/\r?\n/)
  .filter(l=>l.includes("=")&&!l.trim().startsWith("#"))
  .map(l=>{const i=l.indexOf("=");return [l.slice(0,i).trim(),l.slice(i+1).trim()];}));
const c=new pg.Client({host:env.DB_HOST,port:+env.DB_PORT,database:env.DB_NAME,
  user:env.DB_USER,password:env.DB_PASSWORD,ssl:false});
await c.connect(); await c.query("SET search_path TO softhamdev, public");
const {rows}=await c.query(`
 SELECT COUNT(*)::int total,
        COUNT(*) FILTER (WHERE ped_situacao IN ('F','L'))::int marcados_faturado,
        COUNT(*) FILTER (WHERE COALESCE(btrim(ped_nffat),'')<>'')::int com_nf,
        COUNT(*) FILTER (WHERE ped_situacao IN ('F','L') AND COALESCE(btrim(ped_nffat),'')='')::int faturado_SEM_nf,
        COUNT(*) FILTER (WHERE ped_situacao NOT IN ('F','L') AND COALESCE(btrim(ped_nffat),'')<>'')::int com_nf_SEM_status
   FROM pedidos`);
console.table(rows);
