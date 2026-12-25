# AGENTS.md

给在本仓库工作的 Agent 的规则。本仓库是 DeepSeek Harness 的「职场工作台」插件 `dsh-andy-workbench`。

## 1. 先开分支，不许直接改 main

- 动手前先从最新 `main` 切分支：

  ```sh
  git switch main
  git pull --ff-only
  git switch -c <type>/<short-name>   # 如 feat/note-filter、fix/timer-sound、docs/agents-md
  ```

- 改动只提交到分支，通过 Pull Request 合入 `main`。
- 禁止直接 `git push origin main`、强推或改写 `main` 历史。
- 如果已经不小心改到 `main`：把改动挪到新分支，`main` 复位到 `origin/main`，不要继续在 `main` 上提交。

## 2. 不许传密钥和密码

- 不提交任何密钥、token、密码、私钥、证书、Cookie、`.env`、云凭据、本地数据库或用户数据。
- `.gitignore` 已拦截常见敏感文件，**不要用 `git add -f` 绕过**。
- 代码里不硬编码密钥：用环境变量或本机未跟踪的本地配置；文档、示例只写占位符（如 `<YOUR_API_KEY>`）。
- 提交前用 `git diff --cached` 自查。
- 万一已经提交：立刻作废并轮换该密钥，再清理历史（只改 `.gitignore` 没有用）。

## 3. 改完跑一遍检查

```sh
npm run check
```

它检查：

- `index.js`、`client.js` 语法（`node --check`）
- `package.json`、`locale/*.json` 是合法 JSON
- `dsh.bundle` / `dsh.client` 声明与对应文件存在
- 已跟踪文件里没有敏感文件名或明显的密钥内容
- `npm pack --dry-run` 的打包清单正常

全部通过才算改完；失败就修，不要删掉检查来绕过。

改了界面或运行时行为，还要在 DeepSeek Harness 里实际加载插件、点一遍相关功能。

## 4. PR 必须先问我，我确认了才能合并

- 开 PR、合并 PR 之前，必须先问我；**只有我明确确认后，才能合并**。
- 禁止自行合并 PR（包括 squash merge、admin merge、auto-merge）。
- 可以先建分支、提交并开 PR 给我看；但合并这一步必须等我确认。
