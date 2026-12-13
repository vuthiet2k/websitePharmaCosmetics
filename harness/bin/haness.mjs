#!/usr/bin/env node
// Điểm vào CLI `haness`. Chạy được cả trong brain (bin/) lẫn bản vendored trong dự án (harness/bin/).
import { main } from '../core/cli/main.mjs';

await main();
