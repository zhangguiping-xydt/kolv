// Curated pre-change test and source bindings used in both comparisons.
export const seeds = {
  5736: [
    "template_filter",
    "named-filter",
    "tests/test_templating.py::test_template_filter_with_name",
    "src/flask/sansio/app.py#App.template_filter",
    "已有带名称的过滤器应按指定名称注册并保留原函数。",
  ],
  6096: [
    "Flask.run",
    "explicit-host",
    "tests/test_basic.py::test_run_server_port",
    "src/flask/app.py#Flask.run",
    "显式传入 localhost 和 8000 时，开发服务器收到相同的主机和端口。",
  ],
  3109: [
    "路由",
    "static-rule",
    "tests/test_routing.py::test_duplicate_rule",
    "src/werkzeug/routing/matcher.py#StateMachineMatcher.add",
    "未限定方法的两条相同静态路径即使端点不同也会被判重。",
  ],
  2792: [
    "data_key",
    "field-validator",
    "tests/test_decorators.py::TestValidatesDecorator::test_validates_with_data_key",
    "src/marshmallow/schema.py#Schema._invoke_field_validators",
    "已有字段校验器对单条和批量输入都使用外部键报告错误。",
  ],
  2797: [
    "pass_original",
    "collection",
    "tests/test_decorators.py::TestPassOriginal::test_pass_original_many",
    "src/marshmallow/schema.py#Schema._invoke_processors",
    "已验证批量钩子可同时读取处理后的数据与原始列表。",
  ],
  3678: [
    "自动帮助",
    "completion",
    "tests/test_shell_completion.py::test_help_option",
    "src/click/core.py#Command.get_help_option",
    "补全应显示内置帮助选项，关闭自动帮助的子命令应隐藏它。",
  ],
  5917: [
    "provide_automatic_options",
    "disabled",
    "tests/test_basic.py::test_provide_automatic_options_kwarg",
    "src/flask/sansio/app.py#App.add_url_rule",
    "显式禁用自动 OPTIONS 时，GET 路由的 Allow 只包含 GET 和 HEAD。",
  ],
};
