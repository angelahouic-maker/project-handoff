const pending = new Map();
export function loadVendor(file, name) {
  if (!pending.has(file)) {
    pending.set(file,new Promise((resolve,reject)=>{
      const script=document.createElement("script");
      script.src=new URL("./vendor/"+file,import.meta.url);
      script.onload=()=>globalThis[name]?resolve(globalThis[name]):reject(new Error("無法讀取元件 "+file));
      script.onerror=()=>reject(new Error("無法載入元件 "+file));
      document.head.append(script);
    }).catch(error=>{pending.delete(file);throw error;}));
  }
  return pending.get(file);
}
