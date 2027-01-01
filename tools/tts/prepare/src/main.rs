use std::{
    io::{self, BufRead, Write},
    path::Path,
};
use zh_frontend::{
    erhua,
    g2p::{CharToken, ClauseItem, ResolutionSource, WordUnit},
    lexicon::Lexicon,
    sandhi,
    symbols::*,
    MiliYomiZh,
};
fn main() {
    let bytes = miniz_oxide::inflate::decompress_to_vec_zlib(include_bytes!(
        "../../../../.work/zh_frontend/data/jieba_dict.zlib"
    ))
    .unwrap();
    let jieba = jieba_rs::Jieba::with_dict(&mut io::Cursor::new(bytes)).unwrap();
    let lex = Lexicon::load_embedded();
    let yomi = MiliYomiZh::from_file(Path::new(&std::env::args().nth(1).unwrap())).unwrap();
    let mut out = io::BufWriter::new(io::stdout());
    for line in io::stdin().lock().lines() {
        let line = line.unwrap();
        let (text, reading) = line.split_once('\t').unwrap();
        let py: Vec<_> = reading.split_whitespace().collect();
        let chars: Vec<_> = text.chars().collect();
        assert_eq!(chars.len(), py.len(), "{text}");
        let breaks = yomi.predict(text).breaks;
        let mut data = vec![];
        let mut start = 0;
        for end in 0..=chars.len() {
            if end < chars.len() && chars[end].is_alphabetic() {
                continue;
            }
            let mut items = vec![];
            let clause: String = chars[start..end].iter().collect();
            let mut i = start;
            for tag in jieba.tag(&clause, true) {
                let mut tokens = vec![];
                for (j, ch) in tag.word.chars().enumerate() {
                    let mut syl = parse_pinyin(py[i]).unwrap_or_else(|| panic!("{text} {}", py[i]));
                    let is_erhua = ch == '儿'
                        && (syl.tone == 5
                            || erhua::is_productive_erhua_at(
                                &chars,
                                i,
                                j == 0 && tag.word.chars().count() > 1,
                                tag.tag,
                            ));
                    if is_erhua {
                        syl.tone = 5;
                    }
                    let lexical_tone = if syl.tone == 5 && ch == '个' {
                        4
                    } else {
                        syl.tone
                    };
                    tokens.push(CharToken {
                        ch,
                        syl,
                        lexical_tone,
                        is_erhua,
                        no_sandhi: false,
                        source: ResolutionSource::SingleCharFallback,
                        settled: true,
                        char_pos: i,
                        span: None,
                    });
                    i += 1;
                }
                items.push(ClauseItem::Word(WordUnit {
                    surface: tag.word.into(),
                    pos: tag.tag.into(),
                    tokens,
                    is_pre_phonemized: false,
                }));
            }
            assert_eq!(i, end);
            sandhi::apply_clause_sandhi(&mut items, &jieba, &lex);
            for item in items {
                if let ClauseItem::Word(w) = item {
                    for t in w.tokens {
                        if let Some(id) = t.syl.initial {
                            data.push(id)
                        }
                        data.push(34 + (t.syl.final_id - 34) * 5 + t.syl.tone - 1);
                        let k = t.char_pos;
                        if k + 1 < end && breaks[k] > 0 && chars[k + 1] != '儿' {
                            data.push(4 + breaks[k].min(2))
                        }
                    }
                }
            }
            if end < chars.len() {
                match chars[end] {
                    '，' | '：' => data.push(7),
                    '、' => data.push(6),
                    '。' => data.push(8),
                    '？' => data.push(9),
                    '！' => data.push(10),
                    '《' | '》' => (),
                    _ => panic!("{text}"),
                }
            }
            start = end + 1;
        }
        out.write_all(&[u8::try_from(data.len()).unwrap()]).unwrap();
        out.write_all(&data).unwrap();
    }
}
