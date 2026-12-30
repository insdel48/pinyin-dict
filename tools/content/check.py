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

# 独立于 selection 和词条源文件，避免两处一起删掉后漏检。
REQUIRED_READINGS = set("""
皑|ai2 翱|ao2 敖|ao2 笆|ba1 蚌|beng4 簸|bo4 嚓|cha1 杈|cha4 蟾|chan2 嫦|chang2 铛|cheng1 哧|chi1
蜍|chu2 槌|chui2 嗒|da1 打|da2 的|di1 踮|dian3 咚|dong1 嘟|du1 肚|du3 炖|dun4 坊|fang2 嘎|ga1 擀|gan3
咯|ge1 骼|ge2 嗝|ge2 蛤|ge2 葛|ge3 颈|geng3 龚|gong1 箍|gu1 呱|gua1 鹳|guan4 咣|guang1 蝈|guo1
郝|hao3 和|he4 瑚|hu2 糊|hu4 踝|huai2 浣|huan4 荟|hui4 馄|hun2 荚|jia2 毽|jian4 皎|jiao3 啾|jiu1
鸠|jiu1 菌|jun4 咔|ka1 铠|kai3 瞌|ke1 柯|ke1 哐|kuang1 鲲|kun1 斓|lan2 螂|lang2 落|lao4 累|lei2
蜊|li2 笠|li4 廖|liao4 麟|lin2 粼|lin2 隆|long1 珑|long2 噜|lu1 鲈|lu2 鹭|lu4 漉|lu4 摞|luo4 鳗|man2
莓|mei2 蜢|meng3 猕|mi2 麋|mi2 喵|miao1 咩|mie1 抿|min3 抹|mo4 哪|ne2 倪|ni2 蔫|nian1 黏|nian2
咛|ning2 杷|pa2 番|pan1 喷|pen4 怦|peng1 噼|pi1 枇|pi2 扁|pian1 鄱|po2 噗|pu1 麒|qi2 淇|qi2 杞|qi3
蔷|qiang2 橇|qiao1 鳅|qiu1 邱|qiu1 仇|qiu2 蛐|qu1 任|ren2 鳃|sai1 单|shan4 邵|shao4 轼|shi4 唰|shua1
飕|sou1 嗖|sou1 唢|suo3 獭|ta3 挞|ta4 螳|tang2 嚏|ti4 眺|tiao4 饨|tun2 陀|tuo2 娲|wa1 蜿|wan1 桅|wei2
韦|wei2 喔|wo1 蜥|xi1 淅|xi1 羲|xi1 藓|xian3 鲜|xian3 解|xie4 宿|xiu3 漩|xuan2 蚜|ya2 揠|ya4 腌|yan1
燕|yan1 鼹|yan3 咿|yi1 颐|yi2 羿|yi4 蜴|yi4 尹|yin3 饮|yin4 蛹|yong3 俑|yong3 鱿|you2 柚|you4 禺|yu2
竽|yu2 鹬|yu4 攒|zan3 吒|zha1 楂|zha1 查|zha1 蚱|zha4 择|zhai2 蘸|zhan4 湛|zhan4 蟑|zhang1 圳|zhen4
侏|zhu1 镯|zhuo2 渍|zi4 粽|zong4 邹|zou1
""".split())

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
    allowed = (level - LEFT_OUT) | {key[0] for key in REQUIRED_READINGS}
    require(chosen <= allowed, '未登记的补充字：', ''.join(sorted(chosen - allowed)))
    for k,chars in roster.items():
        require(k in table and len(chars)==len(set(chars)),k,'选字表错误')
        for c in chars:
            require(to_tone(k) in readings(c),c,k,'字音错误')
            expected.add(c+'|'+k)
    absent = REQUIRED_READINGS - expected
    require(not absent, '漏收字音：', sorted(absent))
    for key in ('哪|ne2', '吒|zha1'):
        require(['哪吒', 'né zhā'] in entries.get(key, {}).get('w', []), key, '漏收哪吒或注音有误')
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
