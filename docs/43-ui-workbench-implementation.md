# B5｜工作台实现

[现有 Client](../packages/dsh-ui-testing/src/client/plugin.js) 保留原有侧栏、main 和 M1-A fallback。overview 回报 `workflowVersion:1` 后挂载独立 workflow Remote contribution，不为其它版显示操作。支持建/选项目、建任务、选三模式或独立探索、受控 URL 字段 `fixture://library/`、可选粘贴纯文本/Markdown 需求。用同一工作台轮询状态，提供启动、暂停、继续、取消。空、加载、错误和 `partial` 结果均有显示；离开界面中止轮询，不隐式取消后台任务。

已完成任务能够查看系统图节点/边、页面列表和详情、交互事件、需求覆盖、关联、测试点及候选用例，通过权限受限的索引读取证据。仅预览白名单 raster/纯文本，报告以显式下载按钮导出，Client 不直接访问 Host 文件系统。系统图以结构化页面/边列表呈现，不承诺大图布局编辑。报告不作为 HTML 执行。

[Client 合约测试](../packages/dsh-ui-testing/tests/b5-client.test.mjs) 使用生成机制等价的工厂和 React/Remote 替身，覆盖 fallback、创建、状态/命令、证据与导出；不等于真实 Desktop 渲染。安装后另验侧栏、任务交互、Client→Host 真实连接、辅助技术和屏幕布局。候选归档补验覆盖的是 Host 真实工作流，不把它算成工作台画面或控件 E2E。
