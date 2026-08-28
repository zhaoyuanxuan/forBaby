import { constants } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const indexPath = path.join(projectDir, "index.html");
const archiveDir = path.join(projectDir, "archive");
const apiKey = process.env.OPENAI_API_KEY;

if (!apiKey) {
  throw new Error("Missing OPENAI_API_KEY repository secret.");
}

const dateParts = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).formatToParts(new Date());

const part = (type) => dateParts.find((item) => item.type === type)?.value;
const today = `${part("year")}-${part("month")}-${part("day")}`;
const todayZh = `${Number(part("month"))} 月 ${Number(part("day"))} 日`;
const currentHtml = await readFile(indexPath, "utf8");

function extractBriefDate(html) {
  const meta = html.match(/<meta\s+name=["']brief-date["']\s+content=["'](\d{4}-\d{2}-\d{2})["']/i);
  if (meta) return meta[1];

  const visible = html.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  if (!visible) return null;
  return `${visible[1]}-${visible[2].padStart(2, "0")}-${visible[3].padStart(2, "0")}`;
}

function outputText(response) {
  if (typeof response.output_text === "string") return response.output_text;
  return (response.output ?? [])
    .filter((item) => item.type === "message")
    .flatMap((item) => item.content ?? [])
    .filter((item) => item.type === "output_text")
    .map((item) => item.text ?? "")
    .join("\n");
}

function cleanHtml(text) {
  return text
    .trim()
    .replace(/^```html\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
}

function validateHtml(html) {
  const checks = [
    [html.toLowerCase().startsWith("<!doctype html>"), "doctype"],
    [html.includes("36岁全职奶爸转身观察"), "career module"],
    [html.includes("data-category"), "topic filters"],
    [html.includes("copyScript"), "copy buttons"],
    [html.includes("https://"), "source links"],
    [html.includes(todayZh), "current date"],
    [html.toLowerCase().includes("</html>"), "closing html tag"],
  ];
  const failed = checks.filter(([ok]) => !ok).map(([, name]) => name);
  if (failed.length) throw new Error(`Generated page failed validation: ${failed.join(", ")}`);
}

const instructions = `
你是一名谨慎、懂网感的中文内容编辑和单文件网页编辑器。你必须先使用网页搜索，核验最近24—72小时公开可访问的信息，再更新用户给你的现有HTML。

目标博主：36岁，曾在互联网大厂工作并经历裁员，目前全职照护7个月宝宝。除此之外不虚构原公司、岗位、收入、裁员过程、伴侣对话、宝宝反应或家庭消费细节。

内容要求：
1. 常规育儿选题3—5个，至少包括一个高共鸣家庭场景、一个可理性争论的观点、一个与7—12月龄直接相关的实用主题。每个选题保留：标题、今日价值、讨论双方、鲜明但克制的立场、3秒开场、60—90秒口播、互动问题、2—4个来源、风险提示，以及新鲜度/共鸣度/争议度/爸爸适配度四项1—5分。
2. 保留独立固定模块“36岁全职奶爸转身观察”，不计入育儿选题。同步检索中文和英文互联网，至少2个中文来源、2个国际来源，且至少1个研究、统计或高可信机构来源。提炼3—5股彼此可能矛盾的声音，标注平台、语言/地区、日期；互动数字只有来源明确给出时才能写。
3. 职业模块每天换角度，避免照抄前一日。围绕科技裁员、中段职业、男性全职照护、身份、无薪照护、重返职场、技能更新、自由职业或内容创作，选一个适合当天表达的切口，给75—90秒第一人称口播、评论问题和表达雷区。不卖惨、不说教、不强行逆袭，不把裁员都归因于AI。
4. 医疗、营养、睡眠、发育、安全优先引用中国国家卫健委、市场监管总局、中国疾控中心、WHO、儿科学会、医院或同行评审论文。个人经验和医学结论分开，不诊断，不制造焦虑。
5. 微博、小红书、抖音等若无法直接访问，明确写“公开网页讨论信号”，不得冒充热搜，不得捏造排名、阅读、点赞或评论数。

口播风格：真人口语、短句、简单直接，先讲具体动作、日常场景、反差或直给问题。可少量使用“说白了”“真不是”“我第一反应”“先别急”“有点扎心”，最多一个不过时的网络表达。不要写成文章或观点拼盘；删掉正常爸爸不会说出口的句子。避免“首先、其次、最后”“这说明了”“值得我们深思”“在这个时代”“归根结底”“不是A而是B”等模板连接词。

网页要求：
- 只输出完整HTML，不要Markdown代码围栏，也不要解释。
- 沿用输入页面的视觉风格、响应式布局和现有功能。
- 必须是无需构建即可打开的单文件中文网页。
- 必须保留常规选题筛选、展开口播稿、复制口播稿、来源链接。
- 必须保留醒目的“今日首选”和视觉独立的“36岁全职奶爸转身观察”。
- 在<head>中加入或更新：<meta name="brief-date" content="${today}">。
- 页面日期必须是中国时间${today}，正文可自然显示为${todayZh}。
- 来源链接必须是搜索过程中实际找到的可核查网址，事实来源放在口播正文之外。
`;

const prompt = `请把下面的现有网页更新为${today}的全新简报。不要连续重复旧页的核心角度。\n\n现有网页：\n${currentHtml}`;

const response = await fetch("https://api.openai.com/v1/responses", {
  method: "POST",
  headers: {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    model: "gpt-5.6-luna",
    instructions,
    input: prompt,
    tools: [{ type: "web_search" }],
    tool_choice: "auto",
    include: ["web_search_call.action.sources"],
    reasoning: { effort: "low" },
    max_tool_calls: 20,
    max_output_tokens: 20000,
    store: false,
  }),
});

if (!response.ok) {
  throw new Error(`OpenAI API ${response.status}: ${await response.text()}`);
}

const result = await response.json();
let nextHtml = cleanHtml(outputText(result));
if (!nextHtml.includes('name="brief-date"')) {
  nextHtml = nextHtml.replace(
    /<meta\s+charset=["'][^"']+["']\s*\/?>/i,
    (match) => `${match}\n  <meta name="brief-date" content="${today}">`,
  );
}
validateHtml(nextHtml);

const previousDate = extractBriefDate(currentHtml);
await mkdir(archiveDir, { recursive: true });
if (previousDate && previousDate !== today) {
  try {
    await copyFile(indexPath, path.join(archiveDir, `${previousDate}.html`), constants.COPYFILE_EXCL);
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
}

await writeFile(indexPath, `${nextHtml}\n`, "utf8");
console.log(`Generated parenting brief for ${today}.`);
