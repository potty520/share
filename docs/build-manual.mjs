import fs from 'fs'
import os from 'os'
import path from 'path'
import { execFileSync } from 'child_process'
import { fileURLToPath } from 'url'

const manualDir = path.dirname(fileURLToPath(import.meta.url))
const shotDir = path.join(manualDir, 'manual-shots')
const tempRoot = fs.realpathSync(os.tmpdir())
const buildDir = fs.mkdtempSync(path.join(tempRoot, 'share-manual-'))
const work = path.join(buildDir, 'package')
const docxPath = path.join(buildDir, 'manual.docx')
const finalPath = path.resolve(process.argv[2] || path.join(manualDir, '共享交换系统操作手册.docx'))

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
  const style = opts.style ? `<w:pStyle w:val="${opts.style}"/>` : ''
  const align = opts.align ? `<w:jc w:val="${opts.align}"/>` : ''
  const before = opts.before ?? 80
  const after = opts.after ?? 80
  const lines = String(text).split('\n')
  return lines.map((line, i) => {
    const spacing = `<w:spacing w:before="${i === 0 ? before : 0}" w:after="${i === lines.length - 1 ? after : 40}" w:line="360" w:lineRule="auto"/>`
    return `<w:p><w:pPr>${style}${spacing}${align}</w:pPr>${run(line, opts)}</w:p>`
  }).join('')
}

function heading(level, text, startPage) {
  const style = level === 1 ? 'Heading1' : level === 2 ? 'Heading2' : 'Heading3'
  const size = level === 1 ? 32 : level === 2 ? 26 : 22
  return `<w:p><w:pPr><w:pStyle w:val="${style}"/><w:keepNext/>${startPage ? '<w:pageBreakBefore/>' : ''}<w:spacing w:before="${level === 1 ? 360 : 240}" w:after="120"/></w:pPr>${run(text, { bold: true, size, color: '000000' })}</w:p>`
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
  let body = `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/>${borders('D9D9D9')}<w:tblLook w:firstRow="1"/></w:tblPr>`
  body += `<w:tblGrid>${headers.map(() => '<w:gridCol/>').join('')}</w:tblGrid>`
  body += '<w:tr><w:trPr><w:cantSplit/><w:tblHeader/></w:trPr>' + headers.map((h) => cell(h, true)).join('') + '</w:tr>'
  for (const row of rows) {
    body += '<w:tr><w:trPr><w:cantSplit/></w:trPr>' + row.map((c) => cell(c, false)).join('') + '</w:tr>'
  }
  body += '</w:tbl>'
  return body + '<w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr></w:p>'
}

function codeBlock(text) {
  return String(text).split('\n').map((line, i, lines) =>
    `<w:p><w:pPr>${i < lines.length - 1 ? '<w:keepNext/>' : ''}<w:shd w:val="clear" w:color="auto" w:fill="F4F6F8"/><w:spacing w:before="0" w:after="0" w:line="276" w:lineRule="auto"/></w:pPr>${run(line || ' ', { code: true, size: 18 })}</w:p>`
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
  return `<w:p><w:pPr><w:keepNext/><w:spacing w:before="160" w:after="40"/><w:jc w:val="center"/></w:pPr><w:r><w:drawing>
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

function render() {
  let body = ''
  body += para('共享交换系统操作手册', { style: 'Title', align: 'center', bold: true, size: 52, color: '000000', before: 1500, after: 240 })
  body += para('门户操作与验收', { align: 'center', size: 24, color: '000000', before: 160, after: 800 })
  body += table(
    ['项目', '内容'],
    [
      ['文档版本', 'V1.3'],
      ['更新日期', '2026年11月29日'],
      ['适用系统', '共享交换系统 1.0.0'],
      ['访问地址', 'http://127.0.0.1:8080/（部署后改为实际地址）'],
      ['适用对象', '系统管理员、业务管理员、数据提供方、数据使用方、安全管理员、运维人员'],
    ]
  )
  body += para('本手册供平台使用方、数据提供方、审批人和运维人员使用。可按菜单查询具体操作，也可按第 19 章完成从数据接入、交换校验到共享调用的验收。截图取自演示环境，菜单与按钮以账号权限和实际版本为准。', { before: 200, after: 80 })

  let startPage = true
  for (const b of blocks) {
    if (b.k === 'h1') {
      body += heading(1, b.t, startPage)
      startPage = false
    }
    else if (b.k === 'h2') body += heading(2, b.t)
    else if (b.k === 'p') body += para(b.t)
    else if (b.k === 'tbl') body += table(b.headers, b.rows)
    else if (b.k === 'code') body += codeBlock(b.t)
    else if (b.k === 'img') body += imageXml(b.file, b.caption)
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
p('截图使用演示数据。正式环境的地址、账号、数据及可见菜单，以部署配置和角色权限为准。')
h2('1.2  修订记录')
tbl(['版本', '日期', '说明'], [
  ['V1.0', '2026-11-22', '首版，按门户菜单说明基本操作。'],
  ['V1.1', '2026-11-28', '补充跨主机数据交换、增量水位、审批授权、代理脱敏、文件续传和验收排障。'],
  ['V1.2', '2026-11-28', '更新登录页截图，说明两级菜单，替换各功能页截图。'],
  ['V1.3', '2026-11-29', '更新统一返回入口、监控截图和两级菜单对照。'],
])
h2('1.3  阅读约定')
p('API 响应中 code 为 0 表示业务成功。message 是提示，traceId 用于排查，data 是业务数据。页面提示失败时，记录操作时间、账号、对象编码和 traceId（若有），交由有权限的人员核对审计与日志。')
h2('1.4  按角色查找操作')
tbl(['读者', '常用章节'], [
  ['数据使用方', '第 3、5、10、11、17 章，登录、找数据、申请共享和调用接口。'],
  ['数据提供方与业务审批人', '第 6、7、10、11 章，登记数据、发布目录、审批和服务上线。'],
  ['系统管理与交换运维', '第 8、9、13 至 16、18 至 20 章，配置任务、核对批次、诊断故障。'],
])
p('在 Word 中打开“视图 → 导航窗格 → 标题”可跳转到对应章节。')

h1('2  环境与账号')
h2('2.1  访问地址')
p('在运行平台的主机上，可用 http://127.0.0.1:8080/ 打开门户。在 Windows 主机上访问虚拟机，应使用虚拟机地址。本次演示环境为 http://192.168.43.128:8080/，地址可能随虚拟机网络变化。')
p('访问门户同一地址下的 /api/health。响应 data.status 为 UP 时，平台健康接口可访问。要验收数据链路，还需完成第 19 章的实跑。')
p('建议使用 Chrome 或 Edge 的较新版本。页面宽度较窄时，右侧表格可能出现横向滚动，把滚动条拉到右侧即可看到“操作”列。')
h2('2.2  演示账号')
p('下表是启用演示数据时的账号示例。请从环境管理员获取当前口令。正式环境应使用个人账号并按岗位分配权限，停用不再需要的演示账号。')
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

h1('3  登录与退出')
h2('3.1  登录')
p('操作步骤：')
p('1. 打开门户地址，进入登录页。')
p('2. 输入环境管理员发放的用户名和口令。')
p('3. 看验证码图片，把图中字符填入验证码框。看不清时点击图片换一张。')
p('4. 点击“登录”。成功后进入工作台。')
p('登录失败时页面会提示原因，常见情况是验证码过期、验证码错误或密码错误。验证码刷新后，必须按新图重新填写，不能沿用上一张图上的字符。')
img('01-login.png', '登录页：用户名、密码、验证码和登录按钮')
h2('3.2  登录状态')
p('访问令牌默认有效 15 分钟。访问令牌过期后，门户可用仍有效的刷新令牌自动续期。刷新令牌默认有效 7 天。自动续期失败时，请重新登录。')
p('这个登录令牌只用于门户页面。外部系统调用开放接口时不使用它，而使用第 11 章的 AppKey 和 AppSecret。')
h2('3.3  退出')
p('点击右上角“系统管理员”，在下拉菜单中选择“退出登录”，回到登录页。退出后本机保存的登录令牌会被清除。')

h1('4  工作台')
p('登录后的首页是工作台。这里汇总资源数量、待办和常用入口，用来确认当天要处理的事项，再进入对应菜单。')
p('页面上方显示当前日期。统计卡片给出目录、任务、接口和告警等数量。下方快捷入口可直接跳到数据目录、交换任务、申请审批、共享服务等页面。数字为 0 或与截图不一致时，表示当前环境的数据不同，不影响操作方法。')
img('02-dashboard.png', '工作台、快捷入口和左侧功能分组')
h2('4.1  使用功能分组')
p('先点击左侧一级功能分组，再点击展开的子菜单。例如，进入交换任务时，先点“交换与共享”，再点“交换任务”。切换一级分组时，先前展开的分组会收起。')
p('通过快捷入口进入功能页，或刷新功能页时，侧栏会自动展开所属分组，并高亮当前功能。工作台可直接点击，也可从功能列表的页头返回。菜单随账号权限显示，完整路径见第 20.1 节。')

h1('5  数据目录')
h2('5.1  查找资源')
p('菜单“数据目录”面向使用方。页面列出已登记的数据资源，顶部统计已发布、待审核和敏感资源数量。可用关键词、分级或状态筛选。')
p('演示环境包含公共信用信息、不动产登记信息、市场主体登记信息、社保参保信息、自然人基础信息、企业基础信息等资源。敏感资源会标出分级。')
img('03-catalog.png', '数据目录列表')
h2('5.2  查看详情')
p('点击某一行的名称或详情，进入资源详情。详情页展示资源编码、分级、数据项，以及哪些字段是敏感项。以企业基础信息为例，法定代表人、注册地址、联系电话会标为敏感。')
p('详情页按钮：')
p('页面左上角的“返回数据目录”可回到目录列表。')
p('申请共享：使用方提交使用申请，进入审批流。')
p('编目维护：维护该资源的编目信息。')
p('物化：把目录数据项落到物理表，见第 6 章。')
img('04-catalog-detail.png', '企业基础信息详情与数据项')

h1('6  编目管理与物化')
h2('6.1  编目管理')
p('目录维护人员进入“编目管理”，填写资源名称、编码、分级、部门、挂接信息、数据项和敏感标记。草稿点击“提交审核”，也可以在编辑窗口点击“保存并提交审核”。')
p('带目录审核权限的人员继续在“编目管理”筛选“待审核”，在资源行点击“审核”。通过后状态为“已发布”，使用方可在“数据目录”中查找。驳回时填写意见，由维护人员修改后重新提交。已发布资源可在该行点击“下架”。共享使用申请在第 10 章处理。')
img('06-catalog-manage.png', '编目管理：编辑、物化、提交审核与下架')
h2('6.2  物化到物理表')
p('物化把目录中的数据项生成或写入到已登记数据源里的物理表，不改变资源的发布状态。')
p('操作步骤：')
p('1. 在编目管理或目录详情中点击“物化”。')
p('2. 选择已启用的目标数据源，先确认平台可以连接该库，目标账号具备本次建表或补列所需的权限。')
p('3. 为演示或试跑填写独立表名，例如 cat_demo_enterprise。使用已有表前，先核对表结构和本次操作范围。')
p('4. 如需写入一行数据项样例值，勾选对应选项。')
p('5. 确认后执行。成功后可到“数据源管理”核对目标库，再到“交换任务”或“共享服务”挂接这张表。')
img('05-materialize.png', '物化对话框：目标库、表名和样例值')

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
h2('7.1  接入 Windows 主机上的 MySQL')
p('1. 确认 Windows MySQL 已启动，监听虚拟机可访问的网卡。用只读账号限定到指定测试库表，并允许虚拟机来源访问。')
p('2. 在“数据源管理”点击“新增数据源”，类型选 MySQL。填写 Windows 主机在虚拟机网络上的地址、监听端口、库名及专用账号。本次 VMware 环境的主机地址示例为 192.168.43.1，MySQL 端口为 3306。平台在虚拟机上运行时，填写 127.0.0.1 会连接虚拟机自身。')
p('3. 保存后点击该行“测试”。超时先检查监听和网络。出现 Access denied 时核对账号、口令和来源主机授权。连接成功后还要在交换任务中确认实际读取到源表。')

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
img('08-task.png', '交换任务列表：调度、运行和实例')
h2('8.1  建任务并单次试跑')
p('1. 点击“新建任务”。选择源端类型。读取已登记的外部数据库时选择外部 JDBC 表，选数据源并填写源表。')
p('2. 进入“字段映射与算子”，设置源字段、目标字段、转换和脱敏。使用“试运行”检查输出字段、样例值和过滤行数。当前版本先映射再过滤，过滤条件引用的字段需保留在映射结果中，并使用映射后的字段名。')
p('3. 指定目标类型、表名或文件路径。试跑使用独立目标。平台库全量写入会覆盖目标表的数据快照，重新执行前须核对目标是否允许覆盖。')
p('4. 保存后进入详情，点击“运行”。在实例列表确认状态和批次号，点击“日志”查看读写行数与失败环节，再用“一致性核对”比对行数和校验值。重跑会产生新批次，需先确认目标和水位的影响。')
h2('8.2  增量水位与定时依赖')
p('有主键的 JDBC 源表，按增量字段和主键记录续读位置。同一增量时间跨批次时，可在次批继续读取。首次起点用来划定读取范围，已有旧水位继续生效，升级不会自动补回过去可能遗漏的数据。需要回补时，先与目标表对账，再制定补跑范围。')
p('没有主键时，系统只提交完整的水位组。单组超限会报错。请先为源表配置合适的主键，或评估资源后调整单批上限，再试跑。')
p('在详情中用“调度设置”配置六段 cron 和启用状态。用“依赖任务 → 添加上游依赖”设置前置任务，保存时会检查循环。配置完成后，等待下一调度点并核对新实例的触发方式和批次号。')

h1('9  数据质量')
p('菜单“数据质量”包含三个页签：质量规则、检核报告、问题工单。')
p('质量规则定义检核逻辑。演示环境有两条企业信息规则：联系电话完整性（QR-ENT-COMPLETENESS，得分 93.33）和统一社会信用代码唯一性（QR-ENT-UNIQUENESS）。')
p('新建规则时选择检测类型、目标表和字段。格式校验填写表达式，时效校验核对阈值和单位。保存后执行检核，在“检核报告”查看总行数、问题行数和样本。')
p('在“问题工单”处理并关闭对应问题，记录处理意见。修复源数据后重新运行规则，并用新报告确认问题行数和得分。关闭工单不会改变已有报告。')
img('09-quality.png', '数据质量：规则列表与得分')

h1('10  申请审批')
p('菜单“申请审批”分为“我的申请”和“待办审批”。')
p('1. 使用方在已发布目录详情点击“申请共享”，或在“申请审批”点击“发起申请”。填写用途、使用范围和日期，提交后在“我的申请”查看节点、意见和结果。')
p('2. 普通资源依次由业务管理员和数据提供方审批。达到平台涉敏阈值的资源，还需由安全管理员审批。当前节点的处理人在“待办审批”查看详情，再选择通过、驳回或转办。只有当前节点的有权处理人才能审批。')
p('3. 申请人在“我的申请”可撤回仍在审批中的申请。已通过且仍可续期的申请，按授权情况点击“续期”。申请详情和消息中心用于确认最终处理结果。')
p('4. 申请关联可签发凭据的共享 API 时，末级审批通过后可生成授权与调用凭据。核对授权状态、到期时间、授权级别及关联凭据。通过授权管理接口回收授权时，关联凭据会联动吊销。对只需停止接口调用的情形，也可在“凭据管理”吊销对应凭据。')
img('10-approval-todo.png', '待办审批：详情、通过、驳回和转办')

h1('11  共享服务')
h2('11.1  服务列表')
p('菜单“共享服务”把目录或内网接口发布成可调用的 API。列表显示服务名称、编码、接入方式、状态和 QPS。顶部按钮为“新建服务”“凭据管理”和“刷新”。')
p('以下是共享服务的配置示例。图 11 展示本机演示环境的三个数据表查询服务。代理服务需在对应环境另行配置。')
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
img('11-share-api.png', '共享服务列表：服务编码、接入方式、状态和操作')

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
p('新建服务时选择“内网接口代理”。填写内网地址、超时和上游请求头，再设置允许对外返回的字段白名单。代理服务上线同样要求填写“返回字段”。')
p('内网地址：对方系统的完整 URL，例如 http://10.0.0.8:8080/api/enterprise 。支持 http 和 https，可以是内网或本机地址。')
p('超时(毫秒)：1000 到 60000，默认 15000。')
p('上游请求头：对方系统要求携带的令牌，只填 JSON 对象。例如 {"Authorization":"Bearer 内网令牌"}。这个令牌由对方系统发给本平台，保存后加密存放，详情页只显示“已配置”或“未配置”，不会再把令牌明文返回到页面。')
p('平台会拒绝链路本地地址 169.254.0.0/16、云主机元数据地址，以及带账号口令的 URL。上游若返回重定向，平台不跟随。响应超过 2MB 会被拒绝。')
p('上线前用“在线调试”确认上游返回 JSON 对象或记录列表。平台把选定字段放入响应的 data.list。在线调试和低密级调用时还需配置“脱敏字段”，响应不再附带原始 upstream 内容。原有调用方应改为读取 data.list。')
p('保存后点击该行“上线”。调用方访问平台开放地址。平台按配置将 GET 查询参数或 POST JSON 参数转给上游。上游返回 4xx 或 5xx 时，开放接口报告上游 HTTP 状态。健康检查代理的示例编码为 INTRANET_HEALTH_PROXY。')

h2('11.4  服务详情')
p('点击“详情/调试”进入服务详情。页面左上角可点击“返回共享服务”。详情区显示服务名称、上线状态、调用路径和 QPS，右侧有“下线”和“复制调用地址”等操作。')
p('基本信息包括服务编码、接入方式、挂接表或内网地址、绑定目录、请求方法、脱敏字段、返回字段和责任说明。点击“复制调用地址”可把开放路径复制给对接方。')
img('13-share-detail.png', '企业基础信息查询的服务详情和参数定义')

h2('11.5  在线调试')
p('详情页打开“在线调试”。每个请求参数有输入框，并带示例值。填写后点击“发送请求”，下方“响应结果”显示本次 JSON。点击“清空结果”可清掉返回内容。')
p('在线调试使用登录会话，并对结果执行脱敏。测试对接方的实际可见数据时，还要用对接方获配的授权级别和调用凭据请求开放接口。')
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
p('只把本次签发的凭据交给指定对接方，使用安全渠道交付。轮换时按约定的宽限期切换；吊销后，使用该凭据的请求会被拒绝。')
img('23-credential.png', '调用凭据管理：AppKey、使用方、状态和吊销')
p('演示凭据是否可用取决于种子数据和有效期。验证时优先签发独立、短期且低密级的测试凭据，用完后吊销。')

h2('11.8  外部系统如何调用')
p('调用地址形式为：')
code('GET 或 POST  http://{平台地址}/api/open/v1/{服务编码}')
p('下面以企业基础信息为例。Windows CMD 可执行以下命令，请替换地址和占位凭据。')
code(`curl.exe -G "http://{平台地址}/api/open/v1/ENTERPRISE_BASE_INFO" ^
  -H "X-App-Key: {AppKey}" ^
  -H "X-App-Secret: {AppSecret}" ^
  --data-urlencode "entName=科技"`)
p('成功时 code 为 0。data 中包含本次请求参数和结果列表，敏感字段按该凭据的授权级别脱敏。返回里的 traceId 可拿到“安全审计”里对照。')
p('内网代理服务的调用方式相同，只是平台会把请求转到内网地址。调用方仍然只持有本平台的 AppKey，不需要知道对方系统的内网令牌。')
code(`curl.exe "http://{平台地址}/api/open/v1/INTRANET_HEALTH_PROXY" ^
  -H "X-App-Key: {该服务签发的 AppKey}" ^
  -H "X-App-Secret: {签发时显示的 Secret}"`)
p('调用被拒绝时，核对服务是否已上线、凭据是否过期或吊销、服务编码和版本是否正确，再检查来源 IP 策略及 QPS。')

h1('12  安全管控')
p('菜单“安全管控”管理分类分级、脱敏和密钥。页签包括安全概览、分类分级模板、分级标签、脱敏规则、密钥管理。')
p('安全概览给出敏感资源数、脱敏规则数、分级标签数和密钥数量，并用图显示分级分布（内部、敏感、核心）以及标签落在字段还是目录上。')
p('调整分级或脱敏规则后，回到共享服务详情核对“脱敏字段”。已经签发的凭据按授权级别决定能看到脱敏后的值还是更完整的值，修改规则后用在线调试再打一次确认。')
p('先用合成值做“脱敏试算”，再核对目录分级、返回字段和脱敏字段配置。使用低密级测试凭据请求开放接口，检查整个响应没有出现本应脱敏的原值。密钥管理中的轮换用于维护密钥元数据版本，应用的 JWT 签名密钥和加密主密钥由部署配置管理。')
img('15-security.png', '安全管控概览：分级分布和标签类型')

h1('13  文件交换')
p('菜单“文件交换”用于文件上传、下载、校验和传输任务。顶部统计文件数、文件量、传输成功率和任务数。')
p('文件列表可按文件名、上传人或 MD5 查找。门户会分片上传，分片齐全后合并并校验。门户上传中断时，重新选择文件会创建新会话。通过接口续传的客户端应保留原 uploadId，查询已收分片并补传缺片。最终以列表记录、字节数和校验结果判断是否成功。')
p('下载后核对字节数和 MD5 或 SHA-256。下载中断、文件为空或校验不符时，重新发起下载并保留文件 ID、时间和错误提示。成功提示不能替代文件完整性校验。')
p('在“传输任务”点击“新建传输任务”，核对模式、源和目标路径，以及定时配置。首次用测试目录验证。有失败任务时，先看任务错误，再到安全审计按 file 模块和时间筛选。')
img('16-file.png', '文件交换：文件列表、下载、校验和删除')

h1('14  安全审计')
p('菜单“安全审计”记录谁在什么时间做了什么。页签为操作日志、统计分析、数据流转追踪、异常行为。右上角可导出审计报表。')
p('操作日志可按操作人、动作、模块、结果和时间范围查询。每行有操作时间、操作人、动作、模块、对象、结果、来源 IP 和耗时。点击“详情”查看该次请求的更多内容。')
p('审计可用于查找登录、审批、凭据签发、服务上线和文件操作。先按业务对象、动作和时间范围定位记录。')
p('交换任务优先在“数据流转追踪”按批次号查询，从源端、任务到目标端对照。接口问题保留响应 traceId，结合请求时间和服务编码查找；页面没有对应筛选项时，由运维在服务日志中按 traceId 查询。导出审计记录前确认日期范围与接收人的权限。')
img('17-audit.png', '安全审计：操作日志')

h1('15  监控告警')
h2('15.1  运行态势')
p('菜单“监控告警”的上半部分是平台运行态势，约每 60 秒刷新，也可点击“立即刷新”。卡片显示任务成功率、今日 API 调用、活跃告警和今日交换行数。')
p('下方三张图分别是交换量趋势、成功率趋势和部门共享排行。没有采集到数据时，对应图显示暂无数据。')
img('18-monitor.png', '平台运行态势')
h2('15.2  告警与报表')
p('继续向下是“告警与运维报表”。告警记录列出触发时间、规则、级别、指标值和次数。未确认的告警点击“确认”，确认后状态变为已确认。')
p('另有“告警规则”和“运维报表”页签。报表可按日报、周报、月报切换，查看部门共享排行和任务健康度。')
p('新增规则后，核对指标、比较符、阈值、持续时间和通知渠道，再用可控的测试条件验证告警生成。确认告警只标记已处理，仍需检查故障是否恢复。')
img('19-monitor-alert.png', '告警记录：级别、次数和确认')

h1('16  页面返回')
p('功能列表及管理页面的左上角统一提供“返回工作台”。打开目录详情、交换任务详情、新建交换任务或共享服务详情时，该入口会显示目标列表的名称。')
p('例如从工作台打开交换任务，再进入“新建交换任务”。点击左上角“返回交换任务”可回到任务列表。随后点击“返回工作台”即可回到首页。直接打开或刷新子页面时也可使用这些入口。')
img('20-task-create.png', '新建交换任务页面左上角的返回入口')

h1('17  消息中心')
p('菜单“消息中心”接收审批、告警、公告和任务结果。页签为消息、公告、通道配置、使用反馈。')
p('消息列表显示标题、内容、类型和时间。未读消息标题前有标记。点击“标记已读”处理单条，或点击“全部标为已读”。可用“全部消息 / 未读”切换。没有未读时，“全部标为已读”不可用。')
p('有权限的用户可在公告页签发布通知，在通道配置中维护发送渠道。使用方可按资源类型、资源 ID 和评分提交反馈，后续到反馈列表查看状态和回复。反馈回复使用有通知管理权限的账号，实际入口取决于部署版本和角色。')
p('右上角铃铛的数字是未读数量，点击可进入消息中心。')
img('21-message.png', '消息中心：未读消息和标记已读')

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

h1('19  端到端业务验收')
h2('19.1  从源表到交换结果')
p('1. 准备少量合成记录，记下源表预期行数。先在“数据源管理”确认连通性，再用只读账号抽取测试表。')
p('2. 在“交换任务”选择对应数据源及源表，设置映射并保存。首次试跑写入独立目标表。预览后执行一次，记录任务编码和批次号。')
p('3. 查看实例日志，核对读写行数、预期过滤行数与目标表，再执行一致性核对。验收须确认预期与实际行数和校验值一致。若页面提示与实际值不符，请查批次日志及实例核对接口。')
p('跨主机验收示例为 Windows MySQL → 虚拟机 MySQL。一次隔离测试实际读取 3 行、写入 3 行，逐条对照和批次校验均通过。隔离实例的批次不会出现在常驻门户的任务列表中。')
h2('19.2  从目录发布到调用验证')
p('1. 在“编目管理”登记并提交资源，由目录审核人通过后发布。需要生成目标表的，先按第 6 章物化并验收。')
p('2. 创建并上线共享服务，绑定相应目录并核对返回字段。使用方提交共享申请，由当前节点审批人依次处理。')
p('3. 核对授权状态和期限，通过安全渠道交付当前凭据。使用相同授权级别调用，验证返回字段、脱敏状态和实际调用结果。')
p('4. 进行反向验证。试用已吊销的独立测试凭据，或下线专用测试服务，确认调用被拒绝。回收测试凭据，在审计和监控中核对相应记录。')

h1('20  附录')
h2('20.1  菜单对照')
tbl(
  ['一级入口', '子菜单', '页面路径', '用来做什么'],
  [
    ['工作台', '直接打开', '/dashboard', '查看汇总和进入常用功能'],
    ['目录与数据', '数据目录', '/catalog', '查找资源、看详情、申请共享'],
    ['目录与数据', '编目管理', '/catalog-manage', '维护资源、提交审核、物化'],
    ['目录与数据', '数据源管理', '/datasource', '登记库、文件和消息通道'],
    ['目录与数据', '数据质量', '/quality', '规则、报告和问题工单'],
    ['交换与共享', '交换任务', '/task', '配置并运行同步任务'],
    ['交换与共享', '文件交换', '/file', '上传、下载和校验文件'],
    ['交换与共享', '申请审批', '/approval', '我的申请和待办审批'],
    ['交换与共享', '共享服务', '/share-api', '发布 API、调试、文档和凭据'],
    ['安全与审计', '安全管控', '/security', '分级、脱敏和密钥'],
    ['安全与审计', '安全审计', '/audit', '查询操作日志并导出'],
    ['运维与系统', '监控告警', '/monitor', '看态势并确认告警'],
    ['运维与系统', '消息中心', '/message', '读消息、公告和反馈'],
    ['运维与系统', '用户与权限', '/user', '用户、角色和组织'],
  ]
)
h2('20.2  令牌用途')
tbl(
  ['令牌', '放在哪里', '谁使用'],
  [
    ['登录访问令牌', '门户登录会话，管理 API 的 Authorization 请求头', '已登录用户或有权限的管理客户端'],
    ['AppKey / AppSecret', '开放接口请求头 X-App-Key、X-App-Secret', '外部系统调用 /api/open/v1'],
    ['上游内网令牌', '新建代理服务时的“上游请求头”', '只由本平台转发给内网系统，调用方看不到'],
    ['Agent 节点令牌', '节点心跳、命令和分片请求的 nodeToken', '已注册的对应节点'],
  ]
)
h2('20.3  常见问题排查')
tbl(['现象', '先核对什么'], [
  ['门户打不开', '核对访问的主机地址和端口。用同一地址访问 /api/health。'],
  ['菜单或操作按钮不可见', '先展开所属功能分组，再核对账号角色、对象状态和当前审批节点。'],
  ['任务成功但写入 0 行', '对照映射后字段、试运行过滤行数、增量起点和已保存水位。'],
  ['共享服务拒绝调用', '核对上线状态、服务版本、凭据期限、来源 IP、授权级别和 QPS。'],
  ['文件下载中断', '核对下载的字节数和校验值。保留批次、文件 ID 和时间。'],
])
h2('20.4  环境边界与验收范围')
p('正式环境应关闭演示种子和验证码明文回传。MySQL 模式必须配置独立的 JWT 签名密钥，中心和 worker 使用一致的签名密钥。口令、调用密钥和安装凭证应通过专门渠道发放。')
p('H2 和隔离 MySQL 环境已对业务接口主流程做过验收。部署配置、监控链路、真实中间件联动和生产负载按目标环境单独验收。')

const documentXml = render()

fs.mkdirSync(path.join(work, 'word', '_rels'), { recursive: true })
fs.mkdirSync(path.join(work, 'word', 'media'), { recursive: true })
fs.mkdirSync(path.join(work, '_rels'), { recursive: true })

for (const image of images) {
  const src = path.join(shotDir, image.file)
  fs.copyFileSync(src, path.join(work, 'word', 'media', image.name))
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
  <w:style w:type="paragraph" w:styleId="Title">
    <w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:qFormat/>
    <w:rPr><w:b/><w:color w:val="000000"/><w:sz w:val="52"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/>
    <w:pPr><w:outlineLvl w:val="0"/></w:pPr>
    <w:rPr><w:b/><w:color w:val="000000"/><w:sz w:val="32"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/>
    <w:pPr><w:outlineLvl w:val="1"/></w:pPr>
    <w:rPr><w:b/><w:color w:val="000000"/><w:sz w:val="26"/></w:rPr>
  </w:style>
</w:styles>`

const footer = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:p>
    <w:pPr><w:jc w:val="center"/></w:pPr>
    <w:r><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="微软雅黑"/><w:color w:val="555555"/><w:sz w:val="16"/></w:rPr><w:t xml:space="preserve">共享交换系统操作手册  V1.3    第 </w:t></w:r>
    <w:fldSimple w:instr="PAGE"><w:r><w:rPr><w:sz w:val="16"/></w:rPr><w:t>1</w:t></w:r></w:fldSimple>
    <w:r><w:rPr><w:sz w:val="16"/></w:rPr><w:t xml:space="preserve"> 页</w:t></w:r>
  </w:p>
</w:ftr>`

fs.writeFileSync(path.join(work, '[Content_Types].xml'), contentTypes)
fs.writeFileSync(path.join(work, '_rels', '.rels'), packageRels)
fs.writeFileSync(path.join(work, 'word', 'document.xml'), documentXml)
fs.writeFileSync(path.join(work, 'word', 'styles.xml'), styles)
fs.writeFileSync(path.join(work, 'word', 'footer.xml'), footer)
fs.writeFileSync(path.join(work, 'word', '_rels', 'document.xml.rels'), documentRels)

const ps1 = path.join(buildDir, 'zip-manual.ps1')
const psLiteral = (value) => "'" + value.replace(/'/g, "''") + "'"
const entries = [
  '[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml',
  'word/footer.xml', 'word/_rels/document.xml.rels', ...images.map(({ name }) => `word/media/${name}`),
]
fs.writeFileSync(ps1, `
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$ErrorActionPreference = 'Stop'
$zip = [System.IO.Compression.ZipFile]::Open(${psLiteral(docxPath)}, [System.IO.Compression.ZipArchiveMode]::Create)
try {
  foreach ($entry in @(${entries.map(psLiteral).join(',')})) {
    $source = Join-Path ${psLiteral(work)} $entry
    [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $source, $entry, [System.IO.Compression.CompressionLevel]::Optimal)
  }
} finally {
  $zip.Dispose()
}
Write-Output 'ZIP_OK'
`, 'utf8')

try {
  execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps1], { stdio: 'inherit' })
  fs.copyFileSync(docxPath, finalPath)
  console.log('DOCX', finalPath)
  console.log('BYTES', fs.statSync(finalPath).size)
  console.log('IMAGES', images.length)
} finally {
  const relative = path.relative(tempRoot, fs.realpathSync(buildDir))
  if (/^share-manual-[^/\\]+$/.test(relative)) fs.rmSync(buildDir, { recursive: true, force: true })
}
