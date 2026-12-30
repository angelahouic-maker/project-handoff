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

// STORE keeps videos byte-for-byte intact and avoids recompressing the DOCX.
async function bundle(files) {
  const crcTable=Uint32Array.from({length:256},(_,n)=>{
    for(let bit=0;bit<8;bit++) n=(n>>>1)^((n&1)?0xedb88320:0);
    return n;
  });
  const parts=[],directory=[];
  let offset=0, directorySize=0;
  if(files.length>=65535) throw Error("附件過多，請分批匯出。");
  for(const {name,blob} of files){
    const filename=new TextEncoder().encode(name);
    if(offset+blob.size+directorySize+filename.length*2+100>=0xffffffff)
      throw Error("檔案合計超過 ZIP 容量，請分批匯出。");
    let crc=-1;
    const reader=blob.stream().getReader();
    while(true){
      const {done,value}=await reader.read();
      if(done) break;
      for(const byte of value) crc=(crc>>>8)^crcTable[(crc^byte)&255];
    }
    const header=new DataView(new ArrayBuffer(30));
    header.setUint32(0,0x04034b50,true);
    header.setUint16(4,20,true);
    header.setUint16(6,0x800,true);
    header.setUint16(12,33,true);
    header.setUint32(14,~crc,true);
    header.setUint32(18,blob.size,true);
    header.setUint32(22,blob.size,true);
    header.setUint16(26,filename.length,true);
    const central=new DataView(new ArrayBuffer(46));
    central.setUint32(0,0x02014b50,true);
    central.setUint16(4,20,true);
    new Uint8Array(central.buffer,6,26).set(new Uint8Array(header.buffer,4));
    central.setUint32(42,offset,true);
    directory.push(central,filename);
    parts.push(header,filename,blob);
    offset+=30+filename.length+blob.size;
    directorySize+=46+filename.length;
  }
  const end=new DataView(new ArrayBuffer(22));
  end.setUint32(0,0x06054b50,true);
  end.setUint16(8,files.length,true);
  end.setUint16(10,files.length,true);
  end.setUint32(12,directorySize,true);
  end.setUint32(16,offset,true);
  return new Blob([...parts,...directory,end],{type:"application/zip"});
}

async function wordImage(blob,attachment,ImageRun){
  const bitmap=await createImageBitmap(blob);
  try{
    let type={"image/jpeg":"jpg","image/png":"png","image/gif":"gif"}[attachment.type];
    if(!type){
      const canvas=document.createElement("canvas");
      canvas.width=bitmap.width;
      canvas.height=bitmap.height;
      canvas.getContext("2d").drawImage(bitmap,0,0);
      blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
      if(!blob) throw Error("圖片轉檔失敗");
      type="png";
    }
    const scale=Math.min(560/bitmap.width,620/bitmap.height,1);
    return new ImageRun({type,data:new Uint8Array(await blob.arrayBuffer()),
      transformation:{width:Math.max(1,Math.round(bitmap.width*scale)),height:Math.max(1,Math.round(bitmap.height*scale))}});
  } finally {bitmap.close();}
}

export async function exportLog(input,{project,author,readMedia,download=transferDownload}) {
  const records=Array.isArray(input)?input:[input];
  if(!records.length) throw Error("請先選取紀錄。");
  const {Document,Table,TableRow,TableCell,Paragraph,TextRun,ImageRun,Packer,WidthType}=await loadVendor("docx.js","docx");
  const line=(text,bold=false)=>new Paragraph({children:[new TextRun({text:String(text||"—"),bold})]});
  const lines=text=>String(text||"—").split(/\r?\n/).map(value=>line(value));
  const cell=(value,span=1,header=false)=>new TableCell({columnSpan:span,
    shading:header?{fill:"E3F1EB"}:undefined,children:header?[line(value,true)]:lines(value)});
  const row=(...children)=>new TableRow({children});
  const children=[],files=[];
  const clean=name=>name.replace(/[\\/:*?"<>|\x00-\x1f]/g,"-").slice(0,70).replace(/[. ]+$/,"")||"附件";
  for(const [i,r] of records.entries()){
    const title=typeof project==="function"?project(r):project;
    const writer=typeof author==="function"?author(r):author;
    children.push(new Paragraph({pageBreakBefore:i>0,children:[new TextRun({text:title+"｜工作紀錄　"+r.date,bold:true,size:28})]}));
    children.push(new Table({width:{size:100,type:WidthType.PERCENTAGE},columnWidths:[1550,3150,1400,2900],rows:[
      row(cell(r.section||title,2,true),cell(r.title,2,true)),
      row(cell("進場日期 "+(r.entryDate||"—")),cell("記錄人 "+writer),cell("參與人員 "+(r.participants||"—"),2)),
      row(cell("本週主要工作內容　"+(r.focus||"—"),4,true)),
      row(...["作業日期","工作內容","地點","執行內容與產出"].map(t=>cell(t,1,true))),
      row(cell(r.date),cell(r.activity),cell(r.location),cell(r.result)),
      ...[["異常／問題","problem"],["產出成果里程碑與結論","conclusion"],["下一步","next"]].flatMap(([label,key])=>[
        row(cell(label,4,true)),row(cell(r[key],4))])
    ]}));
    for(const attachment of r.media??[]){
      let blob;
      try{blob=await readMedia(attachment);if(!blob?.size) throw Error();}
      catch{throw Error(`無法讀取「${r.title}」的 ${attachment.name}，請確認附件後重試。`);}
      if(attachment.type.startsWith("image/")){
        try{
          const picture=await wordImage(blob,attachment,ImageRun);
          children.push(line(attachment.name,true),new Paragraph({children:[picture]}));
          continue;
        }catch{ /* Keep unsupported originals in the companion folder. */ }
      }
      const name=`附件/${i+1}-${files.length+1}-${clean(attachment.name)}`;
      files.push({name,blob});
      children.push(line("解壓縮後開啟原檔　"+name,true));
    }
  }
  const doc=new Document({sections:[{children}]});
  const blob=await Packer.toBlob(doc);
  const base=records.length===1?clean(records[0].title||"工作紀錄"):`工作紀錄_${records[0].date}_${records.at(-1).date}_${records.length}筆`;
  if(files.length) download(await bundle([{name:base+".docx",blob},...files]),base+".zip");
  else download(blob,base+".docx");
}
