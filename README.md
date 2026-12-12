# 拼音小字典

给刚学拼音的孩子用。点麦克风读一个音，或者读两三个音节的词语。点对比表里的格子，可以听四声、看汉字、组词和解释。点行首的小图可以看舌头和气流怎么动。也可以从「自己拼」开始。

录音在本机处理，页面切到后台就释放麦克风。没有账号、统计或录音上传。首次联网打开生产版后，应用会在后台缓存界面、字库、图片、音节读音和模型。词语和解释的配音听过后可离线重播。再次打开或切回应用时会检查更新，下载完新版后自动切换。Android Chrome 菜单中选择「添加到主屏幕」即可安装。

## 本地开发

使用 Node.js 22.12 以上版本，在仓库根目录运行以下命令。

```sh
npm ci
npm run dev
```

打开终端显示的本地地址，路径为 `/pinyin-dict/`。麦克风需要 localhost 或 HTTPS。可以直接访问 `#/shi1/狮`、`#/shen1/身` 和 `#/word/shi1-zi5`。

- 模型放在 `public/model/`，文件名为 `encoder.onnx`、`decoder.onnx`、`joiner.onnx` 和 `tokens.txt`。
- 没有 `public/data/dict.json` 时，开发服务与本地构建使用 `tests/fixtures/` 的小字库、一张图和配套的音节录音。加入正式字库后重启开发服务或重新构建。正式资源遵循 [数据约定](docs/数据约定.md)。
- 词语和解释录音用 `src/data/keys.ts` 的 `wordKey(词语, 拼音)` 和 `expKey(字, 音节键)` 生成文件名，再加 `.mp3`。构建时扫描实际文件，写入 `public/data/audio.json`。缺少录音时只显示文字。

## 本机配音

在装有 mlx-audio、FFmpeg 和两个本地模型的 Apple 芯片 Mac 上运行。首次使用先把拼音词典装进项目目录。

```sh
uv pip install --target tools/voice/.deps pypinyin==0.55.0
~/.local/share/uv/tools/mlx-audio/bin/python tools/voice/make.py --sample --limit 5
~/.local/share/uv/tools/mlx-audio/bin/python tools/voice/make.py --shard 1/4
```

第一条配音命令只处理样本中前 5 个不同的词语和前 5 条解释，保存在 `tests/fixtures/audio/`。正式运行读取 `public/data/dict.json`，输出到 `public/audio/word/` 和 `public/audio/exp/`。省略分片选项即可处理全部内容。分片从 1 开始，四份分别用 1/4 至 4/4。中断后重复原命令，已通过的文件自动跳过。

本地 Qwen3-TTS CustomVoice 用 Serena 配音，剪静音、统一响度后输出单声道 24 kHz、32 kbps MP3。Qwen3-ASR 听写最终文件，词语按听写文本的带调拼音核对，解释去掉标点后按字核对，相似度至少 90%。这种核对不能直接测出声调，拼音词典对轻声或多音字的标注也可能导致误拒。每条最多试 5 次，每 50 条保存进度到 `tools/voice/.work/`。未通过的条目及听写记录在 `tools/voice/failed.json`，不会写进音频目录。配音后重新构建或重启开发服务以更新清单。

## 检查与发布

```sh
npm run typecheck
npm test
npm run build
npm exec vite preview
```

安装 Playwright 自带的 Chromium 后，在生产预览运行时执行 `node tests/browser.mjs`，可以用假麦克风验收样本字库和离线流程。命令后可加截图目录。

开发服务不注册离线缓存。用生产预览检查离线功能，等待服务工作线程激活后刷新，再断网重开。GitHub 仓库的 Pages 发布来源需选择 GitHub Actions。每次推送和合并请求都会检查类型、测试和构建，只有 main 分支推送通过检查才会发布。

## 来源与许可

- 识别模型为 k2-fsa 的 [sherpa-onnx 关键词模型](https://github.com/k2-fsa/sherpa-onnx/releases/tag/kws-models) 中的 `sherpa-onnx-kws-zipformer-zh-en-3M-2025-12-20`，使用 chunk 16、left 64。参考 [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) 的流式推理实现（Apache-2.0）。模型权重的使用与分发以发布方的授权为准。运行库 [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) 使用 MIT 许可。
- 音节索引由 [pypinyin](https://github.com/mozillazg/python-pinyin)（MIT）的读音表整理，合并字库中的音节和词语注音。录音与梅尔特征实现参考旧项目「口语课堂」。
- [霞鹜文楷](https://github.com/lxgw/LxgwWenKai) 和 [Andika](https://software.sil.org/andika/) 使用 SIL OFL 1.1。仓库包含常用汉字、拼音子集和两份许可原文，见 `public/fonts/`。
- 样本 `tests/fixtures/syllables/` 使用 Chen Wang 的 Audio-cmn 原始 MP3。测试文件 `chen-shi1.wav`、`xing1.wav` 由 Chen Wang 的 [Audio-cmn](https://github.com/hugolpz/audio-cmn) 录音转为 16 kHz 单声道并补静音，按原 CC BY-SA 许可分享。`shi1.wav` 来自 [davinfifield/mp3-chinese-pinyin-sound](https://github.com/davinfifield/mp3-chinese-pinyin-sound)（Unlicense），做了相同的格式转换。
- 图标、口腔图和样本狮子插图为本项目绘制。正式字库、插图和音频的来源以相应内容包的说明为准。
