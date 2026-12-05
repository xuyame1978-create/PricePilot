"""Compare the desktop engine with the reviewed upstream cost_accounting.py.

Usage: python tests/finance-parity.py path/to/cost_accounting.py [path/to/node]
"""
import hashlib
import importlib.util
import json
import math
from pathlib import Path
import subprocess
import sys

source = Path(sys.argv[1])
if hashlib.sha256(source.read_bytes()).hexdigest() != "6a0641eb2d0fccee5b796bf12eaf764e545c7dc42b9411fe20b0e4ef1e3f5447":
    raise SystemExit("Use upstream commit 99feee17b04f838cc36634b0c325cb05f5fb9062, unchanged bytes.")
spec = importlib.util.spec_from_file_location("reference", source)
ref = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ref)
node = sys.argv[2] if len(sys.argv)>2 else "node"
root = Path(__file__).resolve().parents[1]


def desktop(data):
    script = "const f=require('./web/finance');console.log(JSON.stringify(f.calculate(JSON.parse(require('fs').readFileSync(0,'utf8')),{count:0})))"
    return json.loads(subprocess.check_output([node,"-e",script],cwd=root,input=json.dumps(data).encode()))


def near(actual, expected, tol=1e-8):
    assert actual is not None and abs(actual-expected)<=tol, (actual, expected)


actual = dict(revenue=30000,avg=100,buy=48,pack=3,ship=4,markdown=2,returns=1,extra=2,rate=2,
              rent=6400,staff=1000,utilities=300,marketing=150,repairs=100,misc=50,
              ownerMode="hourly",hours=8,days=25,wage=30,paid=0,assetMode="items",
              fitCost=30000,fitResidual=6000,fitLife=60,equipCost=6000,equipResidual=0,equipLife=60,
              initialAssets=36000,transfer=0,refTransfer=0,deposit=10000,opening=4000,initialStock=40000,
              depositBack=10000,terminal=8000,lease=24,costMode="unit")
fixed = dict(zip(["rent","employee_wages","utilities","marketing","maintenance","other"],
                 [actual[k] for k in ["rent","staff","utilities","marketing","repairs","misc"]]))
variable = dict(zip(["purchase","packaging","freight","expected_markdown_loss","expected_return_loss","other"],
                    [actual[k] for k in ["buy","pack","ship","markdown","returns","extra"]]))
assets = [{"cost":30000,"residual_value":6000,"useful_life_months":60},
          {"cost":6000,"residual_value":0,"useful_life_months":60}]
dep = ref.derive_monthly_asset_depreciation(assets)["monthly_depreciation_total"]
for local_owner, py_owner in [
    ({"ownerMode":"hourly"},{"input_mode":"hourly","hours_per_day":8,"days_per_month":25,"opportunity_cost_per_hour":30}),
    ({"ownerMode":"monthly","ownerMonth":6000},{"input_mode":"monthly_opportunity_cost","monthly_opportunity_cost":6000}),
    ({"ownerMode":"monthly","ownerMonth":6000,"paid":1000},{"input_mode":"monthly_opportunity_cost","monthly_opportunity_cost":5000}),
    ({"ownerMode":"exclude"},{"input_mode":"exclude"})]:
    acc=ref.calculate_cost_accounting(dict(owner_labor=py_owner,monthly_fixed_costs=fixed,monthly_depreciation={"fixtures":dep},
                                          unit_variable_costs=variable,sales_fee_rate=.02))
    local=desktop({**actual,**local_owner})
    unit=ref.calculate_break_even(acc,100,30000)
    for key, upstream in [("overhead","monthly_fixed_cash_cost_total"),("labor","owner_labor_opportunity_cost"),("dep","monthly_depreciation")]:
        near(local[key]/100,acc[upstream])
    for key, upstream in [("cash","monthly_cash_operating_surplus_estimate"),("economic","monthly_economic_surplus_estimate"),
                          ("cashFloor","cash_break_even_monthly_sales"),("economicFloor","economic_break_even_monthly_sales")]:
        near(local[key]/100,unit[upstream],.010001)
    near(local["margin"],unit["contribution_margin_ratio"])
    near(local["cashSafety"],unit["cash_safety_margin"])
    near(local["economicSafety"],unit["economic_safety_margin"])
    near(local["cashUnits"],math.ceil(unit["cash_break_even_units_at_average_price"]))
    near(local["economicUnits"],math.ceil(unit["economic_break_even_units_at_average_price"]))
    portfolio=ref.calculate_portfolio_break_even(acc,[{"revenue_share":1,"contribution_margin_ratio":.38}],30000,90000,18000,24)
    near(local["recoveryTarget"]/100,portfolio["investment_recovery_monthly_sales_target"],.010001)

mix=[{"average_selling_price":100,"monthly_revenue":20000,"unit_variable_costs":{"purchase":60},"sales_fee_rate":.02},
     {"average_selling_price":100,"monthly_revenue":10000,"unit_variable_costs":{"purchase":110},"sales_fee_rate":0}]
expected=ref.calculate_product_portfolio(acc,mix,30000,90000,18000,24)
observed=desktop({**actual,"ownerMode":"exclude","costMode":"actual","goods":23000,"fees":400,
                  "packing":0,"freight":0,"loss":0,"other":0})
near(observed["margin"],expected["weighted_contribution_margin_ratio"])
near(observed["economic"]/100,expected["monthly_economic_surplus_estimate"])
near(observed["economicFloor"]/100,expected["economic_break_even_monthly_sales"],.010001)
near(observed["recoveryTarget"]/100,expected["investment_recovery_monthly_sales_target"],.010001)
assert desktop({**actual,"avg":20})["cashFloor"] is None
assert ref.calculate_break_even(acc,20,30000)["status"]=="no_positive_contribution"
assert desktop({**actual,"rent":""})["cash"] is None
print("Parity passed: costs, 4 owner treatments, depreciation, fees, two profit measures, floors, safety margins, units, observed loss-making SKU mix and lease recovery target.")
