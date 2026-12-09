const assets = new URL("./ocr/",import.meta.url);
let scriptReady;

export function findTopicBoxes({data,width,height}) {
  const size = width*height;
  const histogram = new Map();
  for (let y=0; y<height; y+=2) {
    for (let x=0; x<width; x+=2) {
      const index = 4*(y*width+x);
      const r=data[index],g=data[index+1],b=data[index+2];
      if (Math.min(r,g,b) > 245 || Math.max(r,g,b)-Math.min(r,g,b) < 8 || r+g+b < 300) continue;
      const key = ((r>>3)<<10) | ((g>>3)<<5) | (b>>3);
      histogram.set(key,(histogram.get(key)??0)+1);
    }
  }
  const palette = [];
  for (const [key,count] of [...histogram].sort((a,b) => b[1]-a[1])) {
    if (count < Math.max(22,size*.000065) || palette.length >= 22) break;
    const color = [(key>>10)*8+3,((key>>5)&31)*8+3,(key&31)*8+3];
    if (palette.some(other => Math.max(...color.map((channel,index) => Math.abs(channel-other[index]))) < 13)) continue;
    palette.push(color);
  }
  const mask = new Uint8Array(size);
  const queue = new Int32Array(size);
  const candidates = [];
  const minWidth = Math.max(26,width*.031);
  const minHeight = Math.max(7,width*.006);
  const margin = Math.max(2,Math.round(width/800));
  for (const [red,green,blue] of palette) {
    for (let i=0;i<size;i++) {
      const offset = i*4;
      mask[i] = Math.abs(data[offset]-red) <= 15 && Math.abs(data[offset+1]-green) <= 15 &&
        Math.abs(data[offset+2]-blue) <= 15 && Math.min(data[offset],data[offset+1],data[offset+2]) < 249 ? 1 : 0;
    }
    // Thin horizontal connectors lack the vertical fill of topic rectangles.
    for (let i=0;i<size;i++) {
      if (mask[i] && (i<width || i>=size-width || !mask[i-width] || !mask[i+width])) mask[i] = 2;
    }
    for (let i=0;i<size;i++) {
      if (mask[i] !== 1) continue;
      let left=width,right=0,top=height,bottom=0,head=0,tail=1;
      queue[0]=i;
      mask[i]=0;
      while (head<tail) {
        const code=queue[head++];
        const x=code%width,y=(code-x)/width;
        left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
        if (x>0 && mask[code-1]===1) { mask[code-1]=0;queue[tail++]=code-1; }
        if (x+1<width && mask[code+1]===1) { mask[code+1]=0;queue[tail++]=code+1; }
        if (y>0 && mask[code-width]===1) { mask[code-width]=0;queue[tail++]=code-width; }
        if (y+1<height && mask[code+width]===1) { mask[code+width]=0;queue[tail++]=code+width; }
      }
      const w=right-left+1,h=bottom-top+1;
      if (w<minWidth || h<minHeight || w<h*1.12 || tail/(w*h)<.31) continue;
      const x=Math.max(0,left-margin),y=Math.max(0,top-margin);
      candidates.push({x,y,w:Math.min(width-x,right+1+margin-x),h:Math.min(height-y,bottom+1+margin-y),weight:tail});
    }
  }
  const boxes=[];
  for (const {weight,...candidate} of candidates.sort((a,b)=>b.weight-a.weight)) {
    const duplicate = boxes.some(box => {
      const overlapX=Math.max(0,Math.min(box.x+box.w,candidate.x+candidate.w)-Math.max(box.x,candidate.x));
      const overlapY=Math.max(0,Math.min(box.y+box.h,candidate.y+candidate.h)-Math.max(box.y,candidate.y));
      return overlapX*overlapY > .66*Math.min(box.w*box.h,candidate.w*candidate.h);
    });
    if (!duplicate) boxes.push(candidate);
  }
  const columns = [];
  const rightEdge = box => box.x+box.w;
  for (const box of boxes.sort((a,b) => rightEdge(a)-rightEdge(b))) {
    const previous = columns.at(-1);
    if (previous && rightEdge(box)-rightEdge(previous[0]) <= Math.max(8,width*.011)) previous.push(box);
    else columns.push([box]);
  }
  const refined=[];
  for (const column of columns) {
    if (column.length < 2) {
      refined.push(...column);
      continue;
    }
    const upper = Math.max(0,Math.min(...column.map(box => box.y))-Math.round(width*.025));
    const lower = Math.min(height,Math.max(...column.map(box => box.y+box.h))+Math.round(width*.025));
    const leftEdges = column.map(box=>box.x).sort((a,b)=>a-b);
    const left = leftEdges[Math.floor(leftEdges.length*.15)];
    const right = rightEdge(column[Math.floor(column.length*.5)]);
    const rowStart = Math.max(left,right-Math.max(12,Math.round((right-left)*.14)));
    const rowEnd = right-Math.max(2,margin);
    const sampleRow = y => {
      let hits=0,red=0,green=0,blue=0;
      for(let x=rowStart;x<rowEnd;x++) {
        const offset=4*(y*width+x);
        const r=data[offset],g=data[offset+1],b=data[offset+2];
        if (Math.min(r,g,b) < 246 && Math.max(r,g,b)-Math.min(r,g,b) >= 8) {
          hits++;red+=r;green+=g;blue+=b;
        }
      }
      return hits >= (rowEnd-rowStart)*.52 ? [red/hits,green/hits,blue/hits] : null;
    };
    const rows = Array.from({length:lower-upper},(_,index) => sampleRow(upper+index));
    const differs = (a,b) => a&&b&&Math.max(...a.map((channel,index)=>Math.abs(channel-b[index])))>35;
    const before=refined.length;
    let start=-1;
    for(let offset=0;offset<=rows.length;offset++) {
      const row=rows[offset];
      const boundary=offset-start>=minHeight && differs(rows[offset-2],row) && differs(rows[offset-2],rows[offset+2]);
      if (start>=0 && (!row || boundary)) {
        if(offset-start>=minHeight) refined.push({x:left,y:upper+start,w:right-left,h:offset-start});
        start=-1;
      }
      if (row && start<0) start=offset;
    }
    if (refined.length===before) refined.push(...column);
  }
  return refined.filter(candidate => !refined.some(box => box.w > candidate.w*1.4 &&
    box.x<=candidate.x+3 && box.x+box.w>=candidate.x+candidate.w-3 &&
    box.y<=candidate.y+3 && box.y+box.h>=candidate.y+candidate.h-3))
    .sort((a,b) => a.x-b.x || a.y-b.y);
}

function compact(text) {
  return text.normalize("NFKC").trim()
    .replace(/([\p{Script=Han}])\s+(?=[\p{Script=Han}])/gu,"$1")
    .replace(/(\d)\s*[-–—]\s*(?=\d)/g,"$1-")
    .replace(/\s+/g," ")
    .replace(/^[_|]+\s*(?=\d)/,"").replace(/\s*[|]+$/,"");
}

export function arrangeTopics(topics,{width,omitLast} = {}) {
  const lanes = [];
  for (const topic of [...topics].sort((a,b) => a.x-b.x)) {
    const lane = lanes.find(items => Math.abs(items[0].x-topic.x) < Math.max(12,width*.025));
    if (lane) lane.push(topic);
    else lanes.push([topic]);
  }
  const ignored = omitLast && lanes.length >= 3 ? lanes.pop().length : 0;
  const level = [];
  const roots = [];
  const codes = new Map();
  let unreadable = 0;
  for (const [depth, lane] of lanes.entries()) {
    level[depth] = [];
    for (const topic of lane.sort((a,b) => a.y-b.y)) {
      let title = compact(topic.text);
      if (/^[\[【][^\]】]{1,15}[\]】](?:\s*[、,]|\s*$)/.test(title) && omitLast) continue;
      if (!title) {
        unreadable++;
        continue;
      }
      const code = title.match(/^(\d+(?:-\d+)+)(?=\D|$)/)?.[1];
      if (code) {
        title = title.replace(/^(\d+(?:-\d+)+)\s*[\[【][^\]】]{1,15}[\]】]\s*/,"$1 ");
      }
      if (/^分項[一二三四五六七八九十0-9]/.test(title)) {
        title = title.replace(/\s*[A-Z]{1,3}\s*組$/i,"");
      }
      const own = {...topic,title,children:[]};
      const codeParent = code?.includes("-") ? codes.get(code.slice(0,code.lastIndexOf("-"))) : null;
      const previous = level.slice(0,depth).findLast(items => items.length) ?? [];
      const candidates = previous.filter(item => item.x+item.w*.7 < topic.x);
      const mid = topic.y+topic.h/2;
      const closest = candidates.reduce((best,item) => !best ||
        Math.abs(item.y+item.h/2-mid) < Math.abs(best.y+best.h/2-mid) ? item : best,null);
      const parent = codeParent ?? closest;
      if (parent) parent.children.push(own);
      else roots.push(own);
      if (code) codes.set(code,own);
      level[depth].push(own);
    }
  }
  const lines = [];
  function append(node,depth) {
    lines.push("  ".repeat(depth)+node.title.slice(0,80));
    node.children.sort((a,b) => a.y-b.y).forEach(child => append(child,depth+1));
  }
  roots.sort((a,b) => a.y-b.y).forEach(node => append(node,0));
  return {outline:lines.join("\n"),nodes:lines.length,ignored,unreadable};
}

function loadTesseract() {
  return scriptReady ??= new Promise((resolve,reject) => {
    const script = document.createElement("script");
    script.src = new URL("tesseract.min.js",assets).href;
    script.onload = () => resolve(window.Tesseract);
    script.onerror = () => {
      script.remove();
      scriptReady = undefined;
      reject(new Error("辨識元件載入失敗，請重新嘗試。"));
    };
    document.head.append(script);
  });
}

function canvasFor(w,h) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d",{willReadFrequently:true});
  ctx.fillStyle = "#fff";
  ctx.fillRect(0,0,w,h);
  return {canvas,ctx};
}

function imageCanvas(image) {
  const largestDimension = Math.max(image.naturalWidth,image.naturalHeight);
  const ratio = Math.min(1,2200/largestDimension,Math.sqrt(3600000/(image.naturalWidth*image.naturalHeight)));
  const width = Math.max(1,Math.round(image.naturalWidth*ratio));
  const height = Math.max(1,Math.round(image.naturalHeight*ratio));
  const {canvas,ctx} = canvasFor(width,height);
  ctx.drawImage(image,0,0,width,height);
  return {canvas,ctx,width,height};
}

function cropAtlas(source,boxes,scale) {
  const gap = 38;
  const width = Math.ceil(Math.max(...boxes.map(box => box.w))*scale)+36;
  const slots = [];
  let height = gap;
  for (const box of boxes) {
    const innerHeight = Math.ceil((box.h-2)*scale);
    slots.push({box,y:height,height:innerHeight});
    height += innerHeight+gap;
  }
  const {canvas,ctx} = canvasFor(width,height);
  ctx.imageSmoothingQuality = "high";
  for (const slot of slots) {
    const {box,y,height:h} = slot;
    const w = Math.ceil((box.w-2)*scale);
    ctx.drawImage(source,box.x+1,box.y+1,box.w-2,box.h-2,16,y,w,h);
    const frame = ctx.getImageData(16,y,w,h);
    const {data} = frame;
    const luminance = i => data[i]*.299+data[i+1]*.587+data[i+2]*.114;
    const interior = [];
    for (let py=.15;py<.9;py+=.13) {
      for (let px=.15;px<.9;px+=.12) {
        interior.push(luminance((Math.floor(py*h)*w+Math.floor(px*w))*4));
      }
    }
    interior.sort((a,b)=>a-b);
    const background = interior[Math.floor(interior.length*.66)];
    const inverse = background < 173;
    for (let index=0;index<data.length;index+=4) {
      const contrast = inverse ? luminance(index)-background : background-luminance(index);
      const gray = 255-Math.max(0,Math.min(255,(contrast-10)*4));
      data[index] = data[index+1] = data[index+2] = gray;
    }
    ctx.putImageData(frame,16,y);
  }
  return {canvas,slots};
}

async function recognizeBoxes(worker,image,boxes,scale,onProgress) {
  const items = [];
  await worker.setParameters({tessedit_pageseg_mode:"6",user_defined_dpi:"300"});
  for(let start=0;start<boxes.length;start+=10) {
    const group = boxes.slice(start,start+10);
    const {canvas,slots} = cropAtlas(image,group,scale);
    const {data} = await worker.recognize(canvas,{}, {blocks:true,text:true});
    const lines = (data.blocks ?? []).flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines));
    for (const slot of slots) {
      const rows = lines.filter(line => {
        const center = (line.bbox.y0+line.bbox.y1)/2;
        return center >= slot.y-2 && center <= slot.y+slot.height+2;
      }).sort((a,b) => a.bbox.y0-b.bbox.y0);
      items.push({...slot.box,text:rows.map(line => line.text.trim()).join(" ")});
    }
    onProgress(`已辨識 ${Math.min(start+10,boxes.length)} / ${boxes.length} 個節點`);
  }
  return items;
}

export async function readScreenshot(image,{omitLast,onProgress}) {
  const source = imageCanvas(image);
  const boxes = findTopicBoxes(source.ctx.getImageData(0,0,source.width,source.height));
  if (boxes.length > 150) throw new Error("偵測到超過 150 個節點。請分段截圖後再辨識。");
  onProgress("正在載入繁體中文辨識元件");
  const engine = await loadTesseract();
  const worker = await engine.createWorker(["chi_tra","eng"],1,{
    workerPath:new URL("worker.min.js",assets).href,
    corePath:new URL("tesseract-core-lstm.wasm.js",assets).href,
    langPath:new URL("lang",assets).href,
    workerBlobURL:false,
    errorHandler:() => {},
    logger: event => {
      if (event.status === "loading language traineddata") onProgress(`正在載入辨識字庫 ${Math.round(event.progress*100)}%`);
    }
  });
  try {
    if (boxes.length >= 2) {
      onProgress(`正在辨識 ${boxes.length} 個節點`);
      const scale = Math.min(5,Math.max(1.5,3800/source.width));
      const topics = await recognizeBoxes(worker,source.canvas,boxes,scale,onProgress);
      const result = arrangeTopics(topics,{width:source.width,omitLast});
      if (result.nodes >= 2) return {...result,flat:false};
    }
    onProgress("正在辨識整張圖片的文字");
    await worker.setParameters({tessedit_pageseg_mode:"11",user_defined_dpi:"300"});
    const scale = Math.min(2.4,3000/Math.max(source.width,source.height));
    const {canvas,ctx} = canvasFor(Math.round(source.width*scale),Math.round(source.height*scale));
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source.canvas,0,0,canvas.width,canvas.height);
    const {data} = await worker.recognize(canvas);
    const lines = data.text.split("\n").map(compact).filter(Boolean).slice(0,150);
    if (!lines.length) throw new Error("沒有讀出可用的文字。請用字體較大的截圖，或分支分開截圖。");
    return {outline:lines.map(line => line.slice(0,80)).join("\n"),nodes:lines.length,ignored:0,unreadable:0,flat:true};
  } finally {
    await worker.terminate();
  }
}
