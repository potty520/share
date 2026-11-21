import fs from 'fs'
import path from 'path'
import { execFileSync } from 'child_process'

const shotDir = 'C:\\Users\\ADMINI~1\\AppData\\Local\\Temp\\cursor\\screenshots'
const outDir = 'D:\\share\\docs'
const work = path.join(outDir, '_manual-build')
const docxPath = path.join(outDir, 'share-manual-tmp.docx')
const finalPath = path.join(outDir, '共享交换系统操作手册.docx')
const shotCopy = path.join(outDir, 'manual-shots')

const images = []

function xml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function pngSize(file) {
  const buf = fs.readFileSync(file)
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) }
}

function run(text, opts = {}) {
  const size = opts.size || 21
  const color = opts.color ? `<w:color w:val="${opts.color}"/>` : ''
  const bold = opts.bold ? '<w:b/>' : ''
  const fonts = opts.code
    ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:eastAsia="微软雅黑"/>'
    : '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="微软雅黑"/>'
  return `<w:r><w:rPr>${fonts}${bold}${color}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr><w:t xml:space="preserve">${xml(text)}</w:t></w:r>`
}

function para(text, opts = {}) {
  const align = opts.align ? `<w:jc w:val="${opts.align}"/>` : ''
  const before = opts.before ?? 80
  const after = opts.after ?? 80
  const lines = String(text).split('\n')
  return lines.map((line, i) => {
    const spacing = `<w:spacing w:before="${i === 0 ? before : 0}" w:after="${i === lines.length - 1 ? after : 40}" w:line="360" w:lineRule="auto"/>`
    return `<w:p><w:pPr>${spacing}${align}</w:pPr>${run(line, opts)}</w:p>`
  }).join('')
}

function heading(level, text) {
  const style = level === 1 ? 'Heading1' : level === 2 ? 'Heading2' : 'Heading3'
  const size = level === 1 ? 32 : level === 2 ? 26 : 22
  return `<w:p><w:pPr><w:pStyle w:val="${style}"/><w:spacing w:before="${level === 1 ? 360 : 240}" w:after="120"/></w:pPr>${run(text, { bold: true, size, color: level === 1 ? '1F4E79' : '2E5090' })}</w:p>`
}

function pageBreak() {
  return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'
}

function borders(color) {
  const edge = (name) => `<w:${name} w:val="single" w:sz="4" w:space="0" w:color="${color}"/>`
  return `<w:tblBorders>${edge('top')}${edge('left')}${edge('bottom')}${edge('right')}${edge('insideH')}${edge('insideV')}</w:tblBorders>`
}

function cell(text, header) {
  const fill = header ? '1F4E79' : 'FFFFFF'
  const color = header ? 'FFFFFF' : '222222'
  const bold = header
  return `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/><w:shd w:val="clear" w:color="auto" w:fill="${fill}"/><w:vAlign w:val="center"/></w:tcPr><w:p><w:pPr><w:spacing w:before="40" w:after="40"/></w:pPr>${run(text, { bold, size: 20, color })}</w:p></w:tc>`
}

function table(headers, rows) {
  let body = `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/>${borders('C5D0DE')}<w:tblLook w:firstRow="1"/></w:tblPr>`
  body += '<w:tr>' + headers.map((h) => cell(h, true)).join('') + '</w:tr>'
  for (const row of rows) {
    body += '<w:tr>' + row.map((c) => cell(c, false)).join('') + '</w:tr>'
  }
  body += '</w:tbl>'
  return body + '<w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr></w:p>'
}

function codeBlock(text) {
  return String(text).split('\n').map((line) =>
    `<w:p><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F4F6F8"/><w:spacing w:before="0" w:after="0" w:line="276" w:lineRule="auto"/></w:pPr>${run(line || ' ', { code: true, size: 18 })}</w:p>`
  ).join('') + '<w:p><w:pPr><w:spacing w:before="80" w:after="80"/></w:pPr></w:p>'
}

function imageXml(file, caption) {
  const src = path.join(shotDir, file)
  if (!fs.existsSync(src)) throw new Error('缺少截图 ' + file)
  const n = images.length + 1
  const { w, h } = pngSize(src)
  const maxCx = 6120130
  const maxCy = 7800000
  let cx = maxCx
  let cy = Math.round(cx * h / w)
  if (cy > maxCy) {
    cy = maxCy
    cx = Math.round(cy * w / h)
  }
  images.push({ file, name: `image${n}.png`, id: `rIdImg${n}` })
  const docPr = n
  return `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="160" w:after="40"/></w:pPr><w:r><w:drawing>
      <wp:inline distT="0" distB="0" distL="0" distR="0">
        <wp:extent cx="${cx}" cy="${cy}"/>
        <wp:effectExtent l="0" t="0" r="0" b="0"/>
        <wp:docPr id="${docPr}" name="图${n}" descr="${xml(caption)}"/>
        <wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>
        <a:graphic>
          <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
            <pic:pic>
              <pic:nvPicPr><pic:cNvPr id="${docPr}" name="image${n}.png"/><pic:cNvPicPr/></pic:nvPicPr>
              <pic:blipFill><a:blip r:embed="rIdImg${n}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
              <pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
            </pic:pic>
          </a:graphicData>
        </a:graphic>
      </wp:inline>
    </w:drawing></w:r></w:p>` + para('图 ' + n + '  ' + caption, { align: 'center', size: 18, color: '666666', before: 40, after: 160 })
}

const blocks = []
const h1 = (t) => blocks.push({ k: 'h1', t })
const h2 = (t) => blocks.push({ k: 'h2', t })
const p = (t) => blocks.push({ k: 'p', t })
const tbl = (headers, rows) => blocks.push({ k: 'tbl', headers, rows })
const code = (t) => blocks.push({ k: 'code', t })
const img = (file, caption) => blocks.push({ k: 'img', file, caption })
const pb = () => blocks.push({ k: 'pb' })

function render() {
  let body = ''
  body += para('共享交换系统', { align: 'center', bold: true, size: 48, color: '1F4E79', before: 1600, after: 200 })
  body += para('操  作  手  册', { align: 'center', bold: true, size: 56, color: '1F4E79', before: 200, after: 400 })
  body += para('门户功能说明  ·  含界面截图', { align: 'center', size: 24, color: '5B6770', before: 200, after: 800 })
  body += table(
    ['项目', '内容'],
    [
      ['文档版本', 'V1.0'],
      ['编写日期', '2026年11月22日'],
      ['适用系统', '共享交换系统 1.0.0'],
      ['访问地址', 'http://127.0.0.1:8080/（部署后改为实际地址）'],
      ['适用对象', '系统管理员、业务管理员、数据提供方、数据使用方、安全管理员、运维人员'],
    ]
  )
  body += para('本文档按系统左侧菜单逐项说明用途、操作步骤和对应界面。截图取自当前演示环境，登录账号为系统管理员。', { before: 200, after: 80 })
  body += pageBreak()

  for (const b of blocks) {
    if (b.k === 'h1') body += heading(1, b.t)
    else if (b.k === 'h2') body += heading(2, b.t)
    else if (b.k === 'p') body += para(b.t)
    else if (b.k === 'tbl') body += table(b.headers, b.rows)
    else if (b.k === 'code') body += codeBlock(b.t)
    else if (b.k === 'img') body += imageXml(b.file, b.caption)
    else if (b.k === 'pb') body += pageBreak()
  }

  body += `<w:sectPr>
    <w:footerReference w:type="default" r:id="rIdFooter"/>
    <w:pgSz w:w="11906" w:h="16838"/>
    <w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="720" w:footer="720" w:gutter="0"/>
  </w:sectPr>`

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
  xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
  xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
  xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
  xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
  <w:body>${body}</w:body>
</w:document>`
}

h1('1  文档说明')
h2('1.1  文档用途')
p('本手册说明共享交换系统门户的日常操作：如何登录、如何查找和申请数据、如何编目和物化、如何配置数据源与交换任务、如何发布共享接口、如何签发调用凭据、如何把内网接口代理成对外接口、以及安全、审计、监控和用户管理。')
p('截图与当前运行中的演示门户一致。正式环境的地址、账号和数据以实际部署为准，菜单名称和操作位置不变。')
h2('1.2  修订记录')
tbl(['版本', '日期', '说明'], [['V1.0', '2026-11-22', '首版。覆盖登录及全部功能菜单，并给出共享接口调用与内网代理步骤。']])
h2('1.3  阅读约定')
p('文中“点击”指用鼠标单击页面上的按钮、页签或菜单。步骤按实际操作顺序编号。蓝色主按钮是当前页面的主要动作，例如“新建服务”“发送请求”“下载 Word 文档”。')
p('系统返回统一结构：code 为 0 表示成功，message 为说明，traceId 用于排查，data 为业务数据。失败时页面会弹出错误提示，同时可在“安全审计”中按操作人、动作和时间核对。')

pb()
h1('2  环境与账号')
h2('2.1  访问地址')
p('浏览器打开门户地址。演示环境为 http://127.0.0.1:8080/ 。健康检查地址为 http://127.0.0.1:8080/api/health ，返回 status 为 UP 表示服务可用。')
p('建议使用 Chrome 或 Edge 的较新版本。页面宽度较窄时，右侧表格可能出现横向滚动，把滚动条拉到右侧即可看到“操作”列。')
h2('2.2  演示账号')
p('演示环境所有账号的初始口令都是 123456。下表按角色列出可直接登录的账号。正式使用前应在“用户与权限”中重置口令。')
tbl(
  ['账号', '姓名', '角色', '主要用途'],
  [
    ['admin', '系统管理员', '系统管理员', '全部菜单，用户、权限、上线、凭据签发'],
    ['bizadmin', '业务管理员', '业务管理员', '目录、审批与业务配置'],
    ['provider', '财务部数据专员', '数据提供方', '提供数据、处理提供方审批'],
    ['consumer', '运营管理部数据专员', '数据使用方', '查询目录、提交共享申请、调用已授权接口'],
    ['security', '安全管理员', '安全管理员', '分级分类、脱敏、密钥与审计'],
    ['ops', '平台交换运维', '交换运维', '任务、节点、监控与文件传输'],
    ['zhangwei', '张伟', '数据使用方', '使用方业务账号'],
    ['lina', '李娜', '数据提供方', '提供方业务账号'],
  ]
)
p('数据使用方登录后看不到“编目管理”和“数据质量”。其余角色按权限显示菜单。本手册截图使用 admin 登录，因此能看到全部菜单。')

pb()
h1('3  登录与退出')
h2('3.1  登录')
p('操作步骤：')
p('1. 打开门户地址，进入登录页。')
p('2. 输入用户名和密码。演示管理员为 admin / 123456。')
p('3. 看验证码图片，把图中字符填入验证码框。看不清时点击图片换一张。')
p('4. 点击“登录”。成功后进入工作台。')
p('登录失败时页面会提示原因，常见情况是验证码过期、验证码错误或密码错误。验证码刷新后，必须按新图重新填写，不能沿用上一张图上的字符。')
img('01-login.png', '登录页：用户名、密码、验证码和登录按钮')
h2('3.2  登录状态')
p('登录后系统签发访问令牌和刷新令牌。访问令牌约 15 分钟有效。这段时间内不操作，再次点击菜单时，页面会自动用刷新令牌换新的访问令牌，不需要重新登录。刷新令牌约 7 天有效。')
p('这个登录令牌只用于门户页面。外部系统调用开放接口时不使用它，而使用第 11 章的 AppKey 和 AppSecret。')
h2('3.3  退出')
p('点击右上角“系统管理员”，在下拉菜单中选择“退出登录”，回到登录页。退出后本机保存的登录令牌会被清除。')

pb()
h1('4  工作台')
p('登录后的首页是工作台。这里汇总资源数量、待办和常用入口，用来确认当天要处理的事项，再进入对应菜单。')
p('页面上方显示当前日期。统计卡片给出目录、任务、接口和告警等数量。下方快捷入口可直接跳到数据目录、交换任务、申请审批、共享服务等页面。数字为 0 或与截图不一致时，表示当前环境的数据不同，不影响操作方法。')
img('02-dashboard.png', '工作台：统计概览与快捷入口')

pb()
h1('5  数据目录')
h2('5.1  查找资源')
p('菜单“数据目录”面向使用方。页面列出已登记的数据资源，顶部统计已发布、待审核和敏感资源数量。可用关键词、分级或状态筛选。')
p('演示环境包含公共信用信息、不动产登记信息、市场主体登记信息、社保参保信息、自然人基础信息、企业基础信息等资源。敏感资源会标出分级。')
img('03-catalog.png', '数据目录列表')
h2('5.2  查看详情')
p('点击某一行的名称或详情，进入资源详情。详情页展示资源编码、分级、数据项，以及哪些字段是敏感项。以企业基础信息为例，法定代表人、注册地址、联系电话会标为敏感。')
p('详情页按钮：')
p('返回：回到目录列表。')
p('申请共享：使用方提交使用申请，进入审批流。')
p('编目维护：维护该资源的编目信息。')
p('物化：把目录数据项落到物理表，见第 6 章。')
img('04-catalog-detail.png', '企业基础信息详情与数据项')

pb()
h1('6  编目管理与物化')
h2('6.1  编目管理')
p('菜单“编目管理”面向目录维护人员。列表展示全部资源，每行可执行编辑、物化、提交审核、下架或删除。已发布资源显示“下架”，草稿或待审资源显示“提交审核”。')
p('编辑时维护资源名称、编码、分级、所属部门、数据项和敏感标记。提交审核后，资源进入“申请审批”等待处理。审核通过并发布后，使用方才能在数据目录中看到并申请。')
img('06-catalog-manage.png', '编目管理：编辑、物化、提交审核与下架')
h2('6.2  物化到物理表')
p('物化把目录中的数据项生成或写入到已登记数据源里的物理表，不改变资源的发布状态。')
p('操作步骤：')
p('1. 在编目管理或目录详情中点击“物化”。')
p('2. 在对话框中选择目标数据源。演示环境可选运营管理部登记库等已启用数据源。')
p('3. 填写目标表名，例如 cat_demo_enterprise。')
p('4. 如需写入一行数据项样例值，勾选对应选项。')
p('5. 确认后执行。成功后可到“数据源管理”核对目标库，再到“交换任务”或“共享服务”挂接这张表。')
img('05-materialize.png', '物化对话框：目标库、表名和样例值')

pb()
h1('7  数据源管理')
p('菜单“数据源管理”登记交换和物化要用的库表、文件和消息通道。每条数据源包含名称、类型、地址、端口、库名和启用状态。')
p('演示环境已登记这些来源：')
tbl(
  ['名称示意', '类型', '地址'],
  [
    ['税务业务库', 'MySQL', '10.20.31.15:3306 / taxdb'],
    ['市场主体库', 'PostgreSQL', '10.20.32.21:5432 / marketdb'],
    ['文件交换通道', 'SFTP', '10.20.33.9:22'],
    ['消息通道', 'Kafka', '10.20.30.8:9092'],
    ['业务接口', 'HTTP', '10.20.30.20:8080'],
  ]
)
p('新增数据源时填写类型、主机、端口、库名或路径，以及账号。启用后，物化、交换任务和库表类共享服务才能选到它。停用后，新任务不应再选择该数据源；已经在运行的任务需要单独停止。')
img('07-datasource.png', '数据源列表：MySQL、PostgreSQL、SFTP、Kafka 和 HTTP')

pb()
h1('8  交换任务')
p('菜单“交换任务”管理库表和增量同步任务。列表给出任务编码、调度方式和运行状态。')
p('演示任务包括：')
p('TASK-CREDIT-CRON：按 cron 表达式 0 0/30 * * * ? 周期执行。')
p('TASK-SOCIAL-INC：社保类增量任务。')
p('TASK-ENT-FULL：企业信息全量任务。')
p('行内操作：')
p('详情：查看源端、目标端、字段映射和最近运行情况。')
p('运行：立即执行一次，不等待下次调度。')
p('实例：查看每一次运行的开始时间、结束时间、成功或失败记录。')
p('新建任务时选择已启用的数据源，指定源表和目标表，选择全量或增量，并填写调度表达式。保存后先在详情中核对映射，再点击运行做一次试跑，到“监控告警”和“安全审计”确认结果。')
img('08-task.png', '交换任务列表：调度、运行和实例')

pb()
h1('9  数据质量')
p('菜单“数据质量”包含三个页签：质量规则、检核报告、问题工单。')
p('质量规则定义检核逻辑。演示环境有两条企业信息规则：联系电话完整性（QR-ENT-COMPLETENESS，得分 93.33）和统一社会信用代码唯一性（QR-ENT-UNIQUENESS）。')
p('操作顺序：先建规则并绑定数据表和字段，再执行检核。检核报告给出得分和问题数量。需要整改的记录转入问题工单，处理完成后回到报告核对分数是否回升。')
img('09-quality.png', '数据质量：规则列表与得分')

pb()
h1('10  申请审批')
p('菜单“申请审批”分为“我的申请”和“待办审批”。')
p('使用方在数据目录详情点击“申请共享”后，申请出现在“我的申请”。可查看当前节点和审批结论。系统管理员自己没有待提交的申请时，这一页为空，这是正常现象。')
p('有审批权限的用户打开“待办审批”。演示环境有两条待办，当前节点为“数据提供方审批”。每行操作：')
p('详情：查看申请的资源、使用方、用途和期限。')
p('通过：同意本次共享，流程进入下一节点或结束。')
p('驳回：退回并填写原因，申请方在“我的申请”中看到驳回说明。')
p('转办：把当前节点交给其他审批人。')
p('处理完成后，结果写入安全审计，申请方会在消息中心收到通知。')
img('10-approval-todo.png', '待办审批：详情、通过、驳回和转办')

pb()
h1('11  共享服务')
h2('11.1  服务列表')
p('菜单“共享服务”把目录或内网接口发布成可调用的 API。列表显示服务名称、编码、接入方式、状态和 QPS。顶部按钮为“新建服务”“凭据管理”和“刷新”。')
p('演示环境已上线的服务：')
tbl(
  ['服务', '编码', '接入方式'],
  [
    ['企业基础信息查询', 'ENTERPRISE_BASE_INFO', '数据表查询'],
    ['社保参保查询', 'HRSS_INSURANCE_QUERY', '数据表查询'],
    ['公共信用信息查询', 'PUBLIC_CREDIT_QUERY', '数据表查询'],
    ['内网健康检查代理', 'INTRANET_HEALTH_PROXY', '内网接口代理'],
  ]
)
p('已上线服务的行内操作是“详情/调试”“下线”“凭据”。下线后外部调用会被拒绝，需要再次上线后才能调用。')
img('11-share-api.png', '共享服务列表，含内网代理服务')

h2('11.2  新建数据表查询服务')
p('点击“新建服务”。接入方式保持“数据表查询”时，按下面填写：')
p('服务名称、服务编码：编码上线后作为调用路径的一部分，建议使用大写英文和下划线，创建后不要随意修改。')
p('绑定目录：选择已发布的目录资源。')
p('数据表名：填写实际要查询的表，例如 demo_enterprise。数据表方式上线前必须已填写数据表和返回字段。')
p('HTTP 方法：GET 或 POST。查询类一般用 GET。')
p('QPS 限制：每秒允许的调用次数，默认 100。')
p('返回字段：逗号分隔，例如 id,name,creditCode。')
p('脱敏字段：逗号分隔，例如 phone,idCard。这些字段在返回中按脱敏规则处理。')
p('责任人、归属部门、服务说明：用于管理和审计。')
p('请求参数定义：每一行是一个查询条件，包含参数名、中文名、类型、示例值和是否必填。可点击“添加参数”增加行。')
p('点击“创建”。新服务先是草稿，确认无误后再上线。')
img('12-share-create.png', '新建共享服务：数据表查询方式')

h2('11.3  把内网接口代理成对外接口')
p('其他系统只提供内网地址时，用同一张新建表单把接入方式改为“内网接口代理”。切换后，表单增加三项，数据表名不再作为上线条件：')
p('内网地址：对方系统的完整 URL，例如 http://10.0.0.8:8080/api/enterprise 。支持 http 和 https，可以是内网或本机地址。')
p('超时(毫秒)：1000 到 60000，默认 15000。')
p('上游请求头：对方系统要求携带的令牌，只填 JSON 对象。例如 {"Authorization":"Bearer 内网令牌"}。这个令牌由对方系统发给本平台，保存后加密存放，详情页只显示“已配置”或“未配置”，不会再把令牌明文返回到页面。')
p('平台会拒绝链路本地地址 169.254.0.0/16、云主机元数据地址，以及带账号口令的 URL。上游若返回重定向，平台不跟随。响应超过 2MB 会被拒绝。')
p('保存后点击该行“上线”。上线成功后，外部系统不直接访问内网地址，而是调用本平台的开放地址。GET 请求会把调用方的查询参数转给内网接口；POST 请求会把 JSON 正文转过去。内网返回非成功状态时，开放接口返回业务错误“内网接口返回 HTTP {状态码}”。')
p('列表中“内网健康检查代理”就是这种方式：内网地址指向本机健康检查，外部通过 /api/open/v1/INTRANET_HEALTH_PROXY 调用。该条服务是当前运行环境里手工创建的，重启演示库后需要按本节重新建立。')

h2('11.4  服务详情')
p('点击“详情/调试”进入服务详情。页头是服务名称、上线状态、调用路径和 QPS，右侧有“返回”“下线”“复制调用地址”。')
p('基本信息包括服务编码、接入方式、挂接表或内网地址、绑定目录、请求方法、脱敏字段、返回字段和责任说明。点击“复制调用地址”可把开放路径复制给对接方。')
img('13-share-detail.png', '企业基础信息查询的服务详情和参数定义')

h2('11.5  在线调试')
p('详情页打开“在线调试”。每个请求参数有输入框，并带示例值。填写后点击“发送请求”，下方“响应结果”显示本次 JSON。点击“清空结果”可清掉返回内容。')
p('在线调试使用当前登录用户的权限，用来给管理员确认接口是否返回预期数据。外部系统不要模仿这个页面去带登录令牌，而要按 11.7 使用 AppKey。')
img('24-share-debug.png', '在线调试：填写参数后返回 JSON')

h2('11.6  接口文档与 Word')
p('详情页打开“接口文档”。页面用表格列出服务名称、请求方式、调用地址、QPS、请求头、请求参数和返回字段，不再把整段原始 JSON 铺在页面上。')
p('点击“下载 Word 文档”。浏览器保存“{服务编码}-接口文档.docx”。文档内包含基本信息、请求头、请求参数、返回字段、curl 示例，以及一段嵌入的返回 JSON 示例。数据表类服务的示例来自最多两行脱敏后的真实数据；内网代理类服务给出结构示例，生成文档时不会真的去调用内网地址。')
img('14-share-doc.png', '接口文档页和“下载 Word 文档”按钮')

h2('11.7  调用凭据在哪里')
p('开放接口的令牌不是登录令牌。它是一对 AppKey 和 AppSecret，放在请求头里：')
tbl(
  ['请求头', '是否必填', '含义'],
  [
    ['X-App-Key', '必填', '调用凭据的 AppKey，在凭据管理中可以看到'],
    ['X-App-Secret', '必填', '对应的密钥。签发时只明文显示一次'],
    ['X-Api-Version', '可选', '指定服务版本；不传则使用当前已发布版本'],
  ]
)
p('查看和签发的位置有两处：')
p('1. 共享服务页点击右上角“凭据管理”，查看全部凭据。')
p('2. 在某一行点击“凭据”，只看这个服务的凭据，并可以签发新的。')
p('签发时选择使用方、有效天数和授权级别。服务必须已经上线，草稿不能签发。Secret 只在签发成功的那一次完整显示，请立即交给对接方保存。列表里之后只能看到 AppKey、使用方、状态和到期时间。')
p('不再允许调用时，点击该凭据的“吊销”。吊销后使用这对密钥的请求会被拒绝。')
img('23-credential.png', '调用凭据管理：AppKey、使用方、状态和吊销')
p('演示环境预置了两对可直接调用的凭据。Secret 已随演示数据写入，只用于演示，正式环境必须吊销并重新签发。')
tbl(
  ['服务编码', 'AppKey', 'AppSecret', '说明'],
  [
    ['ENTERPRISE_BASE_INFO', 'AKDEMOENT0001AB', 'SKdemoEnterpriseSecret2026AAbbCC', '授权级别 3，明文返回范围内字段'],
    ['HRSS_INSURANCE_QUERY', 'AKDEMOHRSS0002CD', 'SKdemoHrssSecret2026CCddEEffGG', '授权级别 1，敏感字段脱敏，约 5 天后到期'],
  ]
)
p('公共信用信息查询没有预置凭据。要调用它，先确认服务已上线，再按上面的步骤签发。')

h2('11.8  外部系统如何调用')
p('调用地址形式为：')
code('GET 或 POST  http://{平台地址}/api/open/v1/{服务编码}')
p('下面以企业基础信息为例。Windows 命令行可执行：')
code(`curl -G "http://127.0.0.1:8080/api/open/v1/ENTERPRISE_BASE_INFO" ^
  -H "X-App-Key: AKDEMOENT0001AB" ^
  -H "X-App-Secret: SKdemoEnterpriseSecret2026AAbbCC" ^
  --data-urlencode "entName=科技"`)
p('成功时 code 为 0。data 中包含本次请求参数和结果列表，敏感字段按该凭据的授权级别脱敏。返回里的 traceId 可拿到“安全审计”里对照。')
p('内网代理服务的调用方式相同，只是平台会把请求转到内网地址。调用方仍然只持有本平台的 AppKey，不需要知道对方系统的内网令牌。')
code(`curl "http://127.0.0.1:8080/api/open/v1/INTRANET_HEALTH_PROXY" ^
  -H "X-App-Key: {该服务签发的 AppKey}" ^
  -H "X-App-Secret: {签发时显示的 Secret}"`)
p('调用被拒绝时，先核对四件事：服务是否为已上线、AppKey 是否吊销或过期、请求头名称是否为 X-App-Key 和 X-App-Secret、是否超过该服务的 QPS。')

pb()
h1('12  安全管控')
p('菜单“安全管控”管理分类分级、脱敏和密钥。页签包括安全概览、分类分级模板、分级标签、脱敏规则、密钥管理。')
p('安全概览给出敏感资源数、脱敏规则数、分级标签数和密钥数量，并用图显示分级分布（内部、敏感、核心）以及标签落在字段还是目录上。')
p('调整分级或脱敏规则后，回到共享服务详情核对“脱敏字段”。已经签发的凭据按授权级别决定能看到脱敏后的值还是更完整的值，修改规则后用在线调试再打一次确认。')
img('15-security.png', '安全管控概览：分级分布和标签类型')

pb()
h1('13  文件交换')
p('菜单“文件交换”用于文件上传、下载、校验和传输任务。顶部统计文件数、文件量、传输成功率和任务数。')
p('文件列表页签可以按文件名、上传人或 MD5 查询。每行提供下载、校验和删除。校验用 MD5 确认文件完整。')
p('点击“上传文件”选择本地文件。上传成功后状态为“已上传”，列表出现文件名、大小、类型、上传人和 MD5。')
p('“传输任务”页签查看分发和定时传输。有失败任务时，先看任务详情中的错误，再在安全审计里按模块 file 过滤。')
img('16-file.png', '文件交换：文件列表、下载、校验和删除')

pb()
h1('14  安全审计')
p('菜单“安全审计”记录谁在什么时间做了什么。页签为操作日志、统计分析、数据流转追踪、异常行为。右上角可导出审计报表。')
p('操作日志可按操作人、动作、模块、结果和时间范围查询。每行有操作时间、操作人、动作、模块、对象、结果、来源 IP 和耗时。点击“详情”查看该次请求的更多内容。')
p('登录、审批通过、签发凭据、创建服务、服务上线和文件导出都会出现在这里。结果为失败的记录用红色标出，排查接口问题时先按 traceId 或动作名筛选。')
img('17-audit.png', '安全审计：操作日志')

pb()
h1('15  监控告警')
h2('15.1  运行态势')
p('菜单“监控告警”的上半部分是平台运行态势，约每 60 秒刷新，也可点击“立即刷新”。卡片显示在线节点、任务成功率、今日 API 调用、活跃告警和今日交换行数。')
p('下方四张图分别是交换量趋势、成功率趋势、节点 CPU 负载和部门共享排行。没有采集到数据时，对应图显示暂无数据。')
img('18-monitor.png', '平台运行态势')
h2('15.2  告警与报表')
p('继续向下是“告警与运维报表”。告警记录列出触发时间、规则、级别、指标值和次数。未确认的告警点击“确认”，确认后状态变为已确认。')
p('另有“告警规则”和“运维报表”页签。报表可按日报、周报、月报切换，查看部门共享排行和任务健康度。')
img('19-monitor-alert.png', '告警记录：级别、次数和确认')

pb()
h1('16  前置节点')
p('菜单“前置节点”查看部门侧交换节点是否在线，以及 CPU、内存、磁盘和版本。')
p('演示环境有两个节点，当前均为离线：财务部前置节点 AG-NODE-2026001，人力资源部前置节点 AG-NODE-2026002。节点离线时，依赖该节点的交换任务不会真正落到部门侧。')
p('页面操作：')
p('下发命令：向指定在线节点发送运维命令。节点离线时命令无法即时执行。')
p('离线摆渡导入：节点不能连平台时，用离线介质导入该节点导出的数据包。')
p('详情：查看心跳历史。')
p('命令记录：查看已经下发的命令和执行结果。')
img('20-agent.png', '前置节点：在线状态与资源占用')

pb()
h1('17  消息中心')
p('菜单“消息中心”接收审批、告警、公告和任务结果。页签为消息、公告、通道配置、使用反馈。')
p('消息列表显示标题、内容、类型和时间。未读消息标题前有标记。点击“标记已读”处理单条，或点击“全部标为已读”。可用“全部消息 / 未读”切换。没有未读时，“全部标为已读”不可用。')
p('公告页签发布全员通知。通道配置维护消息发送渠道。使用反馈按资源类型、资源 ID 和满意度提交，提交记录留在同一页下方。')
p('右上角铃铛的数字是未读数量，点击可进入消息中心。')
img('21-message.png', '消息中心：未读消息和标记已读')

pb()
h1('18  用户与权限')
h2('18.1  用户管理')
p('菜单“用户与权限”的第一个页签是用户管理。可按用户名、部门、角色和状态查询。')
p('点击“新增用户”，填写用户名、姓名、角色、部门和手机号。角色决定登录后能看到哪些菜单。')
p('行内操作：编辑资料、重置口令、删除。停用账号后该用户不能登录；重置口令后把新口令单独告知本人。admin 账号用于系统管理，不要删除。')
img('22-user.png', '用户管理：角色、部门和重置口令')
h2('18.2  角色权限')
p('打开“角色权限”页签。每个角色有名称、编码、权限数和已分配用户数。点击“配置权限”勾选该角色可以访问的菜单和接口。保存后，已登录用户在下次进入页面或刷新令牌后按新权限显示菜单。')
p('演示角色：系统管理员 ADMIN、数据提供方 PROVIDER、数据使用方 CONSUMER、安全管理员 SECURITY、交换运维 OPS、业务管理员 BIZ_ADMIN。')
img('25-role.png', '角色权限：六个内置角色')
h2('18.3  组织架构')
p('“组织架构”页签维护部门树。左侧选择部门，右侧查看该部门信息。数据源、目录、共享服务和用户都要归属到这里的部门。新增部门后，回到用户管理和新建服务页面即可选到。')

pb()
h1('19  一条完整业务路径')
p('从登记数据到外部系统调通，按这个顺序做一遍：')
p('1. 数据源管理：确认源库或内网接口地址可用。')
p('2. 编目管理：新建或编辑资源，提交审核。')
p('3. 申请审批：审批人在待办中通过。')
p('4. 需要落地物理表时，在编目管理点击物化，选择数据源和表名。')
p('5. 库表交换走“交换任务”；直接对外查询走“共享服务”。')
p('6. 共享服务选择数据表查询，或选择内网接口代理并填写内网地址和上游请求头，然后上线。')
p('7. 在详情的在线调试中打一次，确认返回 JSON。')
p('8. 打开接口文档，下载 Word，连同调用地址发给对接方。')
p('9. 点击凭据，签发 AppKey。把只显示一次的 AppSecret 交给对接方。')
p('10. 对接方用 X-App-Key 和 X-App-Secret 调用 /api/open/v1/{服务编码}。')
p('11. 在监控告警查看调用量，在安全审计按动作 SHARE 或开放调用核对结果。')

pb()
h1('20  附录')
h2('20.1  菜单对照')
tbl(
  ['菜单', '路径', '用来做什么'],
  [
    ['工作台', '/dashboard', '查看汇总和进入常用功能'],
    ['数据目录', '/catalog', '查找资源、看详情、申请共享'],
    ['编目管理', '/catalog-manage', '维护资源、提交审核、物化'],
    ['数据源管理', '/datasource', '登记库、文件和消息通道'],
    ['交换任务', '/task', '配置并运行同步任务'],
    ['数据质量', '/quality', '规则、报告和问题工单'],
    ['申请审批', '/approval', '我的申请和待办审批'],
    ['共享服务', '/share-api', '发布 API、调试、文档和凭据'],
    ['安全管控', '/security', '分级、脱敏和密钥'],
    ['文件交换', '/file', '上传、下载和校验文件'],
    ['安全审计', '/audit', '查询操作日志并导出'],
    ['监控告警', '/monitor', '看态势并确认告警'],
    ['前置节点', '/agent', '查看节点、下发命令、离线导入'],
    ['消息中心', '/message', '读消息、公告和反馈'],
    ['用户与权限', '/user', '用户、角色和组织'],
  ]
)
h2('20.2  两种令牌不要混用')
tbl(
  ['令牌', '放在哪里', '谁使用'],
  [
    ['登录访问令牌', '门户自动保存在浏览器中', '只用于登录后的页面操作'],
    ['AppKey / AppSecret', '开放接口请求头 X-App-Key、X-App-Secret', '外部系统调用 /api/open/v1'],
    ['上游内网令牌', '新建代理服务时的“上游请求头”', '只由本平台转发给内网系统，调用方看不到'],
  ]
)
h2('20.3  演示环境注意')
p('当前库里的部门、目录、任务、接口和账号是演示数据，初始口令都是 123456。演示环境的验证码便于联调，正式环境应关闭验证码明文返回，并更换管理员口令、接口密钥和加密密钥。')
p('内网健康检查代理只存在于本次启动后的演示库中。服务重启并重新装载演示数据后，按第 11.3 节重新创建。预置的企业基础信息和社保参保两对 AppKey 可以继续用于演示调用。')
p('文档结束。')

const documentXml = render()

fs.rmSync(work, { recursive: true, force: true })
fs.mkdirSync(path.join(work, 'word', '_rels'), { recursive: true })
fs.mkdirSync(path.join(work, 'word', 'media'), { recursive: true })
fs.mkdirSync(path.join(work, '_rels'), { recursive: true })
fs.mkdirSync(shotCopy, { recursive: true })

for (const image of images) {
  const src = path.join(shotDir, image.file)
  fs.copyFileSync(src, path.join(work, 'word', 'media', image.name))
  fs.copyFileSync(src, path.join(shotCopy, image.file))
}

const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/footer.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>
</Types>`

const rels = images.map((image) =>
  `<Relationship Id="${image.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${image.name}"/>`
).join('')

const documentRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer.xml"/>
  ${rels}
</Relationships>`

const packageRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`

const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="微软雅黑"/><w:sz w:val="21"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/>
    <w:pPr><w:outlineLvl w:val="0"/></w:pPr>
    <w:rPr><w:b/><w:color w:val="1F4E79"/><w:sz w:val="32"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/>
    <w:pPr><w:outlineLvl w:val="1"/></w:pPr>
    <w:rPr><w:b/><w:color w:val="2E5090"/><w:sz w:val="26"/></w:rPr>
  </w:style>
</w:styles>`

const footer = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:p>
    <w:pPr><w:jc w:val="center"/></w:pPr>
    <w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="微软雅黑"/><w:color w:val="888888"/><w:sz w:val="16"/></w:rPr><w:t>共享交换系统操作手册  ·  V1.0</w:t></w:r>
  </w:p>
</w:ftr>`

fs.writeFileSync(path.join(work, '[Content_Types].xml'), contentTypes)
fs.writeFileSync(path.join(work, '_rels', '.rels'), packageRels)
fs.writeFileSync(path.join(work, 'word', 'document.xml'), documentXml)
fs.writeFileSync(path.join(work, 'word', 'styles.xml'), styles)
fs.writeFileSync(path.join(work, 'word', 'footer.xml'), footer)
fs.writeFileSync(path.join(work, 'word', '_rels', 'document.xml.rels'), documentRels)

const ps1 = path.join(outDir, '_zip-manual.ps1')
const workLit = work.replace(/'/g, "''")
const destLit = docxPath.replace(/'/g, "''")
fs.writeFileSync(ps1, `
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
if (Test-Path -LiteralPath '${destLit}') { Remove-Item -LiteralPath '${destLit}' -Force }
$zip = [System.IO.Compression.ZipFile]::Open('${destLit}', [System.IO.Compression.ZipArchiveMode]::Create)
Get-ChildItem -LiteralPath '${workLit}' -Recurse -File | ForEach-Object {
  $rel = $_.FullName.Substring('${workLit}'.Length).TrimStart('\\')
  $rel = $rel.Replace('\\', '/')
  [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $_.FullName, $rel, [System.IO.Compression.CompressionLevel]::Optimal)
}
$zip.Dispose()
Write-Output 'ZIP_OK'
`, 'utf8')

execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1], { stdio: 'inherit' })
fs.rmSync(finalPath, { force: true })
fs.renameSync(docxPath, finalPath)
const finalSize = fs.statSync(finalPath).size
console.log('DOCX', finalPath)
console.log('BYTES', finalSize)
console.log('IMAGES', images.length)
fs.rmSync(ps1, { force: true })
fs.rmSync(work, { recursive: true, force: true })
