# 数据字段与核对示例

金额均沿用该行币种。时间戳包含时区，营业日期按门店当地时间。空白表示未提供，明确观察到的零值才填 0。下面两张表分别记录市场报价与商家经营结果。

## 挂牌观察

| 字段 | 含义 |
| --- | --- |
| `source_name`, `source_type`, `source_url` | 来源名称、方式和原始链接。手工价签及模拟样例可留空链接 |
| `raw_record_id`, `collected_at` | 来源商品编号和本次观察时间。同一编号可有多个观察时点 |
| `product_name`, `brand`, `category`, `specification` | 品名、品牌、品类、规格。无法确认品牌时留空 |
| `listed_price`, `promotion_price`, `shipping_fee`, `currency` | 单件标价、确认有效的活动价、已知运费和币种。未知运费不能视作免运费 |
| `region`, `confidence` | 观察市场；匹配状态为匹配、待确认或排除 |
| `is_simulated` | true 表示模拟。模拟数据不能进入真实行情统计 |

## 门店销售汇总

| 字段 | 含义 |
| --- | --- |
| `source_name`, `collected_at`, `store_id`, `business_date` | 来源、取得时间、门店代号和营业日期 |
| `product_id`, `product_name`, `currency` | 店内商品编号、品名和币种 |
| `unit_list_price`, `units_sold` | 该行同一标价、同一商品的售出件数，售出件数为退款前口径；有多个标价时拆行汇总 |
| `discount_total`, `refund_total` | 当行归属的优惠与退款总额 |
| `net_item_revenue` | 商品净销售额；本样例为标价 × 件数 − 优惠 − 退款，不含另收运费 |
| `variable_cost_total` | 该行实际承担的变动成本总额，考虑退货可回收成本；固定开支单列 |
| `is_simulated` | 是否模拟数据 |

样例以门店、日期、商品、币种和标价区分汇总行。实际对接时还应保存导入批次及源记录标识。平台手续费等若已在收入端扣除，需要统一换算口径，避免在成本端重复扣除。

## 人工复核

样例第一行销售的商品净销售额为 19 × 10 − 10 − 0 = 180 元，扣除变动成本 100 元，贡献为 80 元。这个金额尚未扣除房租、固定工资等固定开支。两天的数据只能演示账目计算，不能验证最优价。
