#!/usr/bin/env bash
# 把 full/ 里的分块源码拼成单文件 index.html
# 用法：bash build.sh
set -u

cd "$(dirname "$0")"

OUT=index.html

{
  cat full/a_head.html
  printf '(function(){\n'
# i18n 核心：T() 在 b_world 的 DIFF/ITEM/W 里就被调用，必须最先
  cat i18n/i18n_core.js; printf '\n'
# b_world.js 自带 'use strict';，这里不再重复输出
  cat full/b_world.js;   printf '\n'
  # 房门（可开关）：b_world 的 isWall/tileBlocked 会调 doorBlockedFast，
  # 必须在 b_world 之后、c_logic 之前（c_logic 的 interact 链和执行逻辑都要用）。
  cat full/g_doors.js;   printf '\n'
  cat full/c_logic.js;   printf '\n'
  cat full/d_actions.js; printf '\n'
  cat full/f_theme.js;   printf '\n'
  # 国际化接入层：要读 startScr/HUD 等节点，放在渲染之后、尾部之前
  cat full/_i18n2d.js;   printf '\n'
  cat full/e_render.js
  # 【IIFE 收尾】开头 printf 了 '(function(){'，必须有对应的 '})();'。
  # 这一行原来藏在 e_render.js 文件末尾，删它尾部的多余括号时被一并删掉了，
  # 导致整包 SyntaxError: Unexpected end of input（所有 JS 一行不执行）。
  # 放在构建脚本里更稳：分块文件只负责自己那段，配对括号由拼装方保证。
  printf '})();\n'
  printf '</script>\n'
  printf '</body>\n'
  printf '</html>\n'
} > "$OUT"
# ===== 最困难模式：独立子页面 hard.html =====
# 分块顺序和 index.html 一致，只在 e_render.js 之后追加 h_hard.js。
# h_hard.js 用「钩子包装」接管 isWall / interact / drawAll，必须排最后。
OUT2=hard.html
{
  cat full/h_hard_head.html
  printf '(function(){'
  printf '\n'
  cat i18n/i18n_core.js; printf '\n'
  cat full/b_world.js;   printf '\n'
  cat full/g_doors.js;   printf '\n'
  cat full/c_logic.js;   printf '\n'
  cat full/d_actions.js; printf '\n'
  cat full/f_theme.js;   printf '\n'
  # 【不打包 _i18n2d.js】hard 子页面不要 English 切换按钮，
  # 也不要 i18n2dRebuild 把 startScr 的文案改回原版那套。
  # T() 在 i18n_core.js 里，已经够了。
  cat full/e_render.js;  printf '\n'
  cat full/h_hard.js
  printf '})();\n'
  printf '</script>'
  printf '\n'
  printf '</body>'
  printf '\n'
  printf '</html>'
  printf '\n'
} > "$OUT2"

# GitHub Pages: thisisunusername.github.io/EFSHTML/HARD
# 子页面同时落到 HARD/index.html，方便直接以目录形式访问。
mkdir -p HARD
cp "$OUT2" HARD/index.html

# 语法自检（需要 node）
check_js() {
  local f="$1"
  if command -v node >/dev/null 2>&1; then
    local L1 L2
    L1=$(grep -n '^<script>$' "$f" | head -1 | cut -d: -f1)
    L2=$(grep -n '^</script>$' "$f" | tail -1 | cut -d: -f1)
    if [ -n "$L1" ] && [ -n "$L2" ]; then
      sed -n "$((L1+1)),$((L2-1))p" "$f" > /tmp/efs_check.js
      if node --check /tmp/efs_check.js; then
        echo "OK: $f ($(wc -c < "$f") bytes) syntax ok"
      else
        echo "SYNTAX FAIL: $f"
        return 1
      fi
    else
      echo "OK: $f ($(wc -c < "$f") bytes) no script tag, skipped"
    fi
  else
    echo "OK: $f ($(wc -c < "$f") bytes) no node, skipped"
  fi
}

check_js "$OUT"  || exit 1
check_js "$OUT2" || exit 1
