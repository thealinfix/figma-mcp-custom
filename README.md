# Figma MCP Custom

Локальный MCP-мост для Figma Desktop на основе MIT-форка [gethopp/figma-mcp-bridge v0.0.29](https://github.com/gethopp/figma-mcp-bridge/tree/v0.0.29). По умолчанию доступны **98 инструментов**: 59 базовых, 31 расширенный инструмент Plugin API и 8 REST-инструментов.

Чтение макета и редактирование идут через **Figma Plugin API**: работают на бесплатном **Figma Starter**, без токена и без квот Figma REST API на редактирование. Права на файл и ограничения самого плана и редактора остаются в силе. Нативные комментарии и история версий — отдельная, необязательная REST-интеграция.

## Быстрый старт

Понадобятся **Node.js 22+** (проверено на Node 22), npm, Git и **Figma Desktop** для macOS или Windows. Импортировать development plugin из локального манифеста в браузере нельзя.

### 1. Клонируйте и соберите

После публикации форка:

```bash
git clone https://github.com/thealinfix/figma-mcp-custom.git
cd figma-mcp-custom
npm install
npm run build
```

Если вам передали ZIP, распакуйте его и выполните две команды `npm` из папки проекта.

### 2. Добавьте MCP-сервер в свой клиент

Сервер запускается по **stdio**: клиент сам вызывает `node`, отдельный HTTP-адрес для MCP настраивать не нужно. Замените `/path/to/figma-mcp-custom` на абсолютный путь к своей папке. Если клиент не находит `node`, укажите абсолютный путь и к Node.js.

**Claude Code / Cursor** — добавьте запись в секцию `mcpServers` проекта (соответственно `.mcp.json` или `.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "figma-custom": {
      "command": "node",
      "args": ["/path/to/figma-mcp-custom/server/dist/index.js"]
    }
  }
}
```

**Codex** — добавьте секцию в `~/.codex/config.toml`:

```toml
[mcp_servers.figma-custom]
command = "node"
args = ["/path/to/figma-mcp-custom/server/dist/index.js"]
```

**DSH (DeepSeek Harness)** — при добавлении MCP-сервера в настройках профиля выберите **stdio** и укажите `command` и `args` из записи `figma-custom` выше.

### 3. Импортируйте плагин и попробуйте

1. В **Figma Desktop** выберите **Plugins → Development → Import plugin from manifest…** и откройте [`plugin/manifest.json`](plugin/manifest.json).
2. Откройте нужный файл и запустите **Plugins → Development → Figma MCP Custom**. Оставьте окно плагина открытым и убедитесь, что он показывает **WebSocket Connected**.
3. Попросите MCP-клиент вызвать `list_files`, затем `get_document`. Если открыто несколько файлов с запущенным плагином, передавайте `fileKey` выбранного файла.

Для записи используйте **Figma Design** с правом редактирования. В **Dev Mode** запись недоступна; в **FigJam** доступны только совместимые операции. Motion, аннотации и другие возможности зависят от редактора, слоя и плана.

По умолчанию мост слушает `127.0.0.1:1995`, а плагин подключается к `ws://localhost:1995/ws`. В `networkAccess.allowedDomains` манифеста указывается `ws://localhost:1995`, без `/ws` и без `127.0.0.1`. Если порт занят, укажите `FIGMA_BRIDGE_PORT` в окружении MCP-сервера, соберите плагин с соответствующим `VITE_FIGMA_BRIDGE_WS` и замените адрес в манифесте. Например, для порта `2995` укажите `ws://localhost:2995` в манифесте и выполните `VITE_FIGMA_BRIDGE_WS=ws://localhost:2995/ws npm run build`. Затем заново импортируйте манифест.

## Обычные комментарии Figma (клавиша C)

Это те же комментарии на холсте, которые можно оставить через **C**, а не слой текста. Работают на Starter через REST API с **Personal Access Token (PAT)** пользователя, которому доступен файл. Создавать или хранить PAT для остальных инструментов не нужно.

1. В аккаунте Figma откройте **Settings → Security → Personal access tokens** (в некоторых версиях организации настроек — секция **Personal access tokens** на вкладке **Account**). Создайте PAT с нужными правами:
   - `file_comments:read` — читать треды и реакции;
   - `file_comments:write` — писать комментарии и реакции, удалять свои;
   - `file_metadata:read` — проверять доступ к файлу при привязке;
   - `file_versions:read` — читать историю версий.
2. В корне проекта скопируйте [`.env.example`](.env.example) в `.env` (`cp .env.example .env`) и подставьте токен в `FIGMA_PAT`. Альтернативы: переменная окружения в процессе сервера, `FIGMA_MCP_ENV_FILE` с абсолютным путём или `~/.config/figma-mcp-custom/.env`. **Не коммитьте `.env` и не вставляйте PAT в чат.**
3. В Figma скопируйте ссылку на файл через **Share → Copy link**. Если `list_files` возвращает ключ сеанса `unsaved-*`, один раз для этого ключа вызовите `bind_file_url` с `sessionFileKey` из `list_files` и `fileUrl` из Figma. Привязка сохраняется локально; если новый запуск плагина выдаст другой временный ключ, привяжите его снова. Можно передать `fileUrl` напрямую любому инструменту комментариев и истории версий.
4. Вызовите `get_comments`; для ответа через `reply_comment` возьмите `commentId` **корневого** комментария, а не отдельного ответа.

В `reply_comment` статус `fixed` добавляет **[Исправлено]** и ✅ к корневому комментарию; `not_fixed` — **[Не исправлено]** и ❌; `in_progress` — **[В работе]** и 👀; `question` — **[Вопрос]**, без реакции. `addReaction: false` отключает автоматический эмодзи. Префикс добавляется к тексту ответа, а реакция — к корневому комментарию. Эти статусы **не закрывают тред**: нативный **Resolve** делается в интерфейсе Figma.

[Официальный лимит Figma REST API](https://developers.figma.com/docs/rest-api/rate-limits/) для комментариев и истории версий на Starter (Tier 2) — **до 5 запросов в минуту**. Ответ со статусом и эмодзи — два запроса. Не используйте `forceRefresh` без необходимости; при HTTP 429 подождите указанное в `Retry-After` время, если оно есть.

## Инструменты

### Базовые — 59

- **Файлы и структура:** `list_files`, `get_document`, `get_selection`, `get_layout_tree`, `get_node`, `get_styles`, `get_metadata`, `get_design_context`, `get_variable_defs`.
- **Экспорт:** `get_screenshot`, `save_screenshots`.
- **Прототипы:** `get_prototype_connections`, `trace_prototype_flow`, `set_reactions` (это взаимодействия прототипа, не эмодзи комментариев).
- **Motion (beta):** `get_motion_styles`, `get_node_motion`, `apply_animation_style`, `remove_animation_style`, `apply_manual_keyframe_track`, `remove_manual_keyframe_track`, `set_timeline_duration`.
- **Правки слоёв:** `set_node_visibility`, `set_text_content`, `set_text_properties`, `set_node_properties`, `set_node_constraints`, `apply_paint_style`, `set_solid_fill`, `set_gradient_fill`, `set_effects`, `set_stroke_properties`, `set_auto_layout`.
- **Создание и импорт:** `create_page`, `create_frame`, `create_section`, `create_text`, `create_shape`, `create_shape_with_text`, `create_image`, `create_svg`, `import_html_layers`, `create_sticky`, `create_connector`.
- **Компоненты:** `create_component_from_node`, `combine_as_variants`.
- **Расположение и дерево:** `duplicate_nodes`, `duplicate_with_offset`, `fit_to_content`, `distribute_horizontally`, `distribute_vertically`, `align_to_grid`, `place_below`, `place_right_of`, `reparent_nodes`, `group_nodes`, `ungroup_node`.
- **Навигация и удаление:** `set_selection`, `scroll_and_zoom_into_view`, `delete_nodes`.

### Расширенный Plugin API — 31

- **Переменные и режимы:** `create_variable_collection`, `create_variable`, `set_variable_value`, `bind_variable`, `delete_variable`, `delete_variable_collection`, `get_selection_variables`.
- **Инстансы и свойства компонентов:** `create_instance`, `swap_instance`, `set_instance_properties`, `detach_instance`, `manage_component_properties`.
- **Локальные стили:** `create_style`, `update_style`, `apply_style`, `delete_style`.
- **Векторы, слои и текст:** `boolean_operation`, `flatten_nodes`, `set_mask`, `set_vector_paths`, `update_image_fill`, `set_node_lock`, `reorder_node`, `set_text_range_style`.
- **Dev handoff:** `get_node_css`, `get_annotations`, `set_annotations`, `get_dev_resources`, `set_dev_resources`.
- **Ассеты и версии:** `export_node_assets`, `save_version`.

### REST — 8

- **Привязка файла и история:** `bind_file_url` (привязать, посмотреть или удалить привязку), `get_file_versions`.
- **Комментарии и реакции:** `get_comments`, `post_comment`, `reply_comment`, `delete_comment`, `add_comment_reaction`, `remove_comment_reaction`.

## Разработка и безопасность

- `npm run build` — компилирует MCP-сервер и Figma-плагин.
- `npm run check` — сборка сервера и плагина, проверка типов плагина и форматирования.
- `npm test` — собирает сервер и запускает тесты REST и интеграционный тест MCP/WebSocket/follower на свободном локальном порту, без обращения к Figma REST API.
- `npm run format` — форматирует исходники Prettier.

Не меняйте локальный биндинг на внешний интерфейс: у HTTP/WebSocket-моста нет аутентификации. Не добавляйте в Git `.env`, локальные привязки файлов или секреты. Используйте мост только с доверенным клиентом и проверяйте команды записи перед выполнением.

Дополнительный `run_script` выключен по умолчанию и **не входит в 98 инструментов**. Он выполняет произвольный JavaScript в контексте открытого файла; включать его стоит только в доверенной среде. Для включения задайте `FIGMA_BRIDGE_ENABLE_RUN_SCRIPT=1` у всех процессов моста, включая лидер; тогда появится 99-й инструмент.

Лицензия: [MIT](LICENSE.md). Исходный проект — [gethopp/figma-mcp-bridge](https://github.com/gethopp/figma-mcp-bridge).
