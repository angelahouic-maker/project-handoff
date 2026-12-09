import {loadVendor} from "./vendor.mjs";

export const mediaTypes=["image/png","image/jpeg","image/gif","image/webp","video/mp4","video/webm"];
const demoDb = "handoff-integrated-media-v1";
let dbPromise;

function mediaDb() {
  return dbPromise ??= new Promise((resolve,reject)=>{
    const req=indexedDB.open(demoDb,1);
    req.onupgradeneeded=()=>req.result.createObjectStore("files");
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  }).catch(error=>{dbPromise=undefined;throw error;});
}

async function mediaTransaction(mode,action) {
  const database=await mediaDb();
  return new Promise((resolve,reject)=>{
    const tx=database.transaction("files",mode);
    const result=action(tx.objectStore("files"));
    tx.oncomplete=()=>resolve(result?.result);
    tx.onabort=()=>reject(tx.error ?? new Error("附件處理失敗。"));
  });
}

export const putLocalMedia=(id,file)=>mediaTransaction("readwrite",store=>store.put(file,id));
export const getLocalMedia=id=>mediaTransaction("readonly",store=>store.get(id));
export const deleteLocalMedia=ids=>mediaTransaction("readwrite",store=>ids.forEach(id=>store.delete(id)));

export function transferDownload(blob,name) {
  const url=URL.createObjectURL(blob);
  const a=document.createElement("a");
  a.href=url;a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1500);
}

export async function exportLog(record,{project,author,readMedia,download=transferDownload}) {
  const {Document,Table,TableRow,TableCell,Paragraph,TextRun,ImageRun,Packer,WidthType}=await loadVendor("docx.js","docx");
  const line=(text,bold=false)=>new Paragraph({children:[new TextRun({text,bold})]});
  const textLines=text=>String(text||"—").split(/\r?\n/).map(value=>line(value));
  const cell=(value,span=1,header=false)=>new TableCell({columnSpan:span,
    shading:header?{fill:"E5EBFA"}:undefined,
    children:Array.isArray(value)?value:[line(value,header)]});
  const row=(...children)=>new TableRow({children});
  const media=[];
  for (const attachment of record.media) {
    if (!["image/png","image/jpeg","image/gif","image/webp"].includes(attachment.type)) {
      media.push(line("影片附件　"+attachment.name+"（請在工作台開啟原檔）"));
      continue;
    }
    let bitmap;
    try {
      const blob=await readMedia(attachment);
      bitmap=await createImageBitmap(blob);
      const scale=Math.min(350/bitmap.width,250/bitmap.height,1);
      const canvas=document.createElement("canvas");
      canvas.width=Math.max(1,Math.round(bitmap.width*scale));
      canvas.height=Math.max(1,Math.round(bitmap.height*scale));
      canvas.getContext("2d").drawImage(bitmap,0,0,canvas.width,canvas.height);
      const png=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
      media.push(line(attachment.name),new Paragraph({children:[new ImageRun({type:"png",
        data:new Uint8Array(await png.arrayBuffer()),transformation:{width:canvas.width,height:canvas.height}})]}));
    } catch {
      media.push(line("圖片附件　"+attachment.name+"（請在工作台開啟原檔）"));
    } finally {bitmap?.close();}
  }
  const table=new Table({width:{size:100,type:WidthType.PERCENTAGE},columnWidths:[1250,3050,1600,3100],rows:[
    row(cell(record.section||project,2,true),cell(record.title,2,true)),
    row(cell("進場日期 "+(record.entryDate||"—")),cell("記錄人 "+author),cell("參與人員 "+(record.participants||"—"),2)),
    row(cell("本週主要工作內容　"+(record.focus||"—"),4,true)),
    row(cell("作業日期",1,true),cell("工作內容",1,true),cell("地點",1,true),cell("執行內容與產出",1,true)),
    row(cell(record.date),cell(textLines(record.activity)),cell(record.location||"—"),cell([...textLines(record.result),...media])),
    ...[["異常／問題","problem"],["產出成果里程碑與結論","conclusion"],["下一步","next"]].flatMap(([label,key])=>[
      row(cell(label,4,true)),row(cell(textLines(record[key]),4))
    ])
  ]});
  const doc=new Document({sections:[{children:[line(project+"｜工作紀錄",true),table]}]});
  const blob=await Packer.toBlob(doc);
  download(blob,(record.title||"工作紀錄").replace(/[\\/:*?"<>|]/g,"-")+".docx");
}
