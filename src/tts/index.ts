let worker:Worker, loading:Promise<void>|undefined
let enable:()=>void
const afterRecognition=new Promise<void>(ok=>{enable=ok})
export function warmVoice(){
  enable()
  void load().catch(()=>{})
}
type Clip={chunks:Float32Array[],done:boolean,wakes:(()=>void)[]}
const clips=new Map<number,Clip>()
function wakeAll(clip:Clip){
  for(const fn of clip.wakes.splice(0))fn()
}
function load(){
  return loading??=new Promise<void>((resolve,reject)=>{
    worker=new Worker(new URL('./worker.ts',import.meta.url),{type:'module'})
    function fail(){
      worker.terminate()
      loading=undefined
      for(const clip of clips.values()){
        clip.done=true
        wakeAll(clip)
      }
      clips.clear()
      reject()
    }
    worker.onerror=fail
    worker.onmessage=({data})=>{
      if(data.failed)return fail()
      if(data.ready)return resolve()
      const clip=clips.get(data.id)
      if(!clip)return
      if(data.done)clip.done=true
      else clip.chunks.push(data.audio)
      wakeAll(clip)
    }
    worker.postMessage({root:new URL(import.meta.env.BASE_URL,location.href).href})
  })
}
// 连点共享同一次合成。只保留最近几条，避免长时间查字时堆积音频。
export async function* explanation(id:number,current:()=>boolean){
  await afterRecognition
  await load()
  if(!current())return
  let clip=clips.get(id)
  if(!clip){
    clip={chunks:[],done:false,wakes:[]}
    clips.set(id,clip)
    if(clips.size>6) clips.delete(clips.keys().next().value!)
    worker.postMessage({id})
  }
  let i=0
  while(current()){
    if(i<clip.chunks.length)yield clip.chunks[i++]
    else if(clip.done)return
    else await new Promise<void>(ok=>{clip!.wakes.push(ok)})
  }
}
