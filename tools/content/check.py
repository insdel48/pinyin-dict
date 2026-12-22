import re, sys
from collections import Counter
from functools import lru_cache
from PIL import Image
from mutagen.mp3 import MP3
from pypinyin import pinyin, Style
from pypinyin.contrib.tone_convert import to_tone, to_normal
from build import HERE, PUBLIC, AUDIO, DICT, WORDS, selection, tones, read_json, build, glossary, meanings
from readings import failures

@lru_cache(None)
def readings(c):
    return set(pinyin(c,style=Style.TONE,heteronym=True)[0])

HAN = re.compile('[\u4e00-\u9fff]')
# 词典腔和孩子看不懂的符号
STIFF = re.compile('表示|的意思|形容|比喻|统称|泛指|[^\u4e00-\u9fff，。！？、：]')

# 一级字里不收的：「么」「哟」只有轻声，放不进四声；另两个不适合孩子。
LEFT_OUT = set('么哟妓淫')

def check(data,words,partial=False):
    errors=[]
    def require(cond,*args):
        if not cond:
            errors.append(' '.join(map(str,args)))
    table,entries = data['syllables'],data['entries']
    require(list(table)==tones(),'音节表或顺序错误')
    expected=set()
    roster=selection()
    level=set((HERE/'level-1.txt').read_text().split())
    chosen={c for chars in roster.values() for c in chars}
    require(level-chosen==LEFT_OUT,'一级字漏收或多收：',''.join(sorted((level-chosen)^LEFT_OUT)))
    for k,chars in roster.items():
        require(k in table and len(chars)==len(set(chars)),k,'选字表错误')
        for c in chars:
            require(c in level and to_tone(k) in readings(c),c,k,'字音错误')
            expected.add(c+'|'+k)
    missing=expected-set(entries)
    print('已写',len(entries),'待写',len(missing),'缺录音',sorted(set(table)-{p.stem for p in AUDIO.glob('*.mp3')}))
    require(partial or not missing,'选字表尚未写完')
    seen=set()
    for k,obj in table.items():
        require(obj['p']==to_tone(k),k,'拼音错误')
        require(obj['c']==[c for c in roster.get(k,'') if c+'|'+k in entries],k,'字表不匹配')
        seen.update(c+'|'+k for c in obj['c'])
        path=AUDIO/(k+'.mp3')
        if not path.exists():
            errors.append('缺录音 '+k)
            continue
        info=MP3(path).info
        require((info.channels,info.sample_rate,info.bitrate)==(1,24000,48000) and info.length>.2,k,'录音参数')
    require(seen==set(entries),'条目与音节不匹配')
    require(not {p.stem for p in AUDIO.glob('*.mp3')}-set(table),'多余录音')
    for pic in (PUBLIC/'pics').glob('*.webp'):
        with Image.open(pic) as im:
            im.load()
            require(im.format=='WEBP' and im.size==(192,192) and pic.stat().st_size<=14000,pic,'图片规格')
    explanations=Counter(row['e'] for row in entries.values())
    for key,row in entries.items():
        c,k=key.split('|')
        e,ep=row['e'],row['ep'].split()
        require(12<=sum('\u4e00'<=ch<='\u9fff' for ch in e)<=32,key,'解释长度',e)
        require(explanations[e]==1,key,'重复解释')
        require(len(ep)==len(e) and all(ch==py for ch,py in zip(e,ep) if not ch.isalnum()),key,'解释注音',e)
        require(1<=len(row['w'])<=6 and len(row['w'])==len({w for w,_ in row['w']}),key,'词数')
        for word,spelling in row['w']:
            py=spelling.split()
            require(c in word and len(word)==len(py),key,'词语或字数',word)
            require(any(ch==c and p in (to_tone(k),to_normal(to_tone(k))) for ch,p in zip(word,py)),key,word,spelling)
            for ch,p in zip(word,py):
                require(p in readings(ch) or p in {to_normal(v).replace('v','ü') for v in readings(ch)},key,ch,p)
        if 'pic' in row:
            require((PUBLIC/'pics'/(row['pic']+'.webp')).is_file(),key,'缺图片')
    used={'|'.join(w) for row in entries.values() for w in row['w']}
    require(partial or used==set(words),'还没写意思的词',sorted(used-set(words))[:20])
    require(partial or used==set(meanings()),'没有字用到的词',sorted(set(meanings())-used)[:20])
    for key,(text,py) in words.items():
        require(6<=len(HAN.findall(text))<=24 and text[-1] in '。！？',key,'意思长度或句尾',text)
        require(not STIFF.search(text),key,'意思用词',text)
        require(len(py.split())==len(text),key,'意思注音',text)
    require(data==build() and words==glossary(data),'请重新生成 dict.json 和 words.json')
    for s,c,want,got in failures():
        require(False,s,c,'应读',want,'标成了',got)
    return errors

if __name__=='__main__':
    errors=check(read_json(DICT),read_json(WORDS),'--partial' in sys.argv)
    for e in errors[:80]:
        print(e)
    sys.exit(bool(errors))
