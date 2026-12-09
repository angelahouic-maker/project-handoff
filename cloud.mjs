import {supabaseUrl,supabasePublishableKey} from "./connection.mjs";
import {loadVendor} from "./vendor.mjs";

export const cloudEnabled = Boolean(supabaseUrl || supabasePublishableKey);
let client;

export async function connectCloud() {
  const url = new URL(supabaseUrl);
  if (url.protocol !== "https:" || !supabasePublishableKey.startsWith("sb_publishable_")) {
    throw new Error("請在 connection.mjs 填入 HTTPS Supabase 網址與 sb_publishable_ 金鑰。");
  }
  const {createClient} = await loadVendor("supabase.js","supabase");
  client = createClient(url.origin,supabasePublishableKey);
  return client;
}

function errorMessage(error) {
  return error.code === "40001" ? "資料已被其他人更新。請重新整理後再送出。" : error.message;
}

export async function rpc(name,args) {
  const {data,error} = await client.rpc(name,args);
  if (error) throw new Error(errorMessage(error));
  return data;
}

export async function saveMedia(path,file) {
  const {error}=await client.storage.from("handoff-media-v1").upload(path,file,{upsert:false,contentType:file.type});
  if(error) throw new Error(errorMessage(error));
}

export async function fetchMedia(path) {
  const {data,error}=await client.storage.from("handoff-media-v1").download(path);
  if(error) throw new Error(errorMessage(error));
  return data;
}
