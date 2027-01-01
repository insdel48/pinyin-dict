import fs from 'node:fs'
import {initSync,Voice} from '../../src/tts/dict_voice.js'
import {unpack,synth} from '../../src/tts/synth.ts'
const read=f=>fs.readFileSync('public/tts/'+f)
initSync({module:read('voice.wasm')})
const voice=new Voice(read('trunk.gguf'),read('suqing.gguf'))
const rows=unpack(fs.readFileSync('public/data/speech.bin'))
const [dir,list,rank=0,n=1]=process.argv.slice(2)
const ids=list?JSON.parse(fs.readFileSync(list)):rows.map((_,i)=>i)
fs.mkdirSync(dir,{recursive:true})
for(const i of ids.filter((_,i)=>i%n==rank)){
 const chunks=[...synth(voice,rows[i])].map(x=>Buffer.from(x.buffer))
 fs.writeFileSync(dir+'/'+i+'.tmp',Buffer.concat(chunks))
 fs.renameSync(dir+'/'+i+'.tmp',dir+'/'+i+'.f32')
}
