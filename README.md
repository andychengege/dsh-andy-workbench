# dsh-andy-workbench

Workplace workbench for DeepSeek Harness: a sidebar entry that puts four small tools in one panel.

- **Off-work countdown** — counts down to your off-work time (default 18:00, editable). When the time is reached it shows a green "已下班，今天辛苦了" message.
- **Sticky notes wall** — add notes with a category (待办 / 工作 / 灵感 / 生活) and a colour; tick them done, delete them, filter by category.
- **Pomodoro timer** — focus timer (default 25 min) and break timer (default 5 min), both adjustable. When a timer ends it plays a sound, shows an in-page notice and a system notification if the browser allows it.
- **Daily review** — three fields: 今天完成了什么 / 今天最大的收获 / 明天第一件事, saved per date so you can look back at earlier days.

Everything is saved locally at `~/.dsh/workbench/data.json` (through a same-origin `/api/workbench/state` route). Nothing leaves your machine.

## Install

From the DSH plugin market (after the entry is listed), or by hand:

```sh
dsh plugin --profile web add dsh-andy-workbench
# or straight from GitHub
dsh plugin --profile web add github:andychengege/dsh-andy-workbench
```

Restart the host (or reload the page after the bundle is active), then open **职场工作台** in the left sidebar.

## Requirements

- DeepSeek Harness `^0.3.0-rc.4`
- Node `>=22.19`

## Data and uninstalling

Data lives in `~/.dsh/workbench/data.json`. Removing the plugin leaves the file in place; delete the folder yourself if you no longer need it.

## License

MIT
