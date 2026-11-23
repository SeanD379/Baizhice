# 百知册 · Baizhice

百知册是一款 AI 学习工作台。把散落在讲义、试卷和笔记里的内容收进课程后，可以在同一个地方读原文、整理知识点、做题和回顾错题。

[在线体验](https://118.193.33.110/baizhice) · [账号与学习空间](docs/account-access.md) · [部署说明](deploy/README.md)

## 从课程资料到复习

1. **导入资料。** 上传 PDF、Word、PPT、图片或纯文本，按课程归档。文字提取在后台运行，识别结果可以和原文件对照核对。
2. **圈选并整理。** 在资料上框选题目或标注重点，将内容收进活页笔记，或整理成练习题集。配置 DeepSeek 后可辅助生成带出处的整理草稿和参考解析，采用前可以人工核对。
3. **练习与复盘。** 在练习中心做原题或知识点练习，按需要进入模拟考试。题集支持合并，做过的题可以收藏或加入错题集。
4. **分享练习。** 老师可用含题目与答案的文件创建练习并分享链接，学生领取后可在自己的学习空间作答。

打开线上页面后，可以用游客身份进入「测试课程」，用内置的初中英语资料体验阅读和练习。游客使用独立的临时学习空间，AI 功能需要登录账号，并由服务端配置模型密钥。

## 本地运行

需要 Node.js 22.13 或以上版本。在仓库根目录运行：

```bash
npm ci --legacy-peer-deps
```

将 `.env.example` 复制为 `.env`，保留示例中的 SQLite 地址。然后运行：

```bash
npm run db:setup
npm run dev
```

浏览器打开 [http://127.0.0.1:4175](http://127.0.0.1:4175)。

- **本机图片 OCR** 可通过 `npm run ocr:setup` 下载识别语言文件。PDF 文字层提取无需这一步。
- **AI 整理、练习和问答** 通过服务端 `.env.local` 中的 `DEEPSEEK_API_KEY` 启用。使用时先核对所选资料，再确认发送。
- **可选的 OXR 高级识别** 需显式启用 `LMS_OXR_ENABLED`。选择并确认后会将原文件发送给 SoMark 服务，适合用公开或自编资料试用。

## 技术与验证

Next.js App Router、React 和 TypeScript 实现工作台，Prisma 与 SQLite 保存学习数据。PDF.js 和 Tesseract.js 负责 PDF 阅读与本机识别，编辑器基于 Tiptap。

`npm run check` 检查类型，`npm test` 运行测试，`npm run build` 执行生产构建。生产运行所需的环境变量和数据备份流程见[部署说明](deploy/README.md)。

- [活页笔记验收记录](docs/notebook-validation.md)
- [资料与练习验收记录](docs/document-practice-validation.md)
