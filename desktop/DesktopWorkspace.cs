using System;
using System.Collections.Generic;
using System.Drawing;
using System.Windows.Forms;

internal sealed class WorkspaceState
{
    public string page { get; set; }
    public string nav { get; set; }
    public bool dialog { get; set; }
    public OverviewData overview { get; set; }
}

internal sealed class OverviewData
{
    public string[] stores { get; set; }
    public string store { get; set; }
    public string period { get; set; }
    public string[][] metrics { get; set; }
    public ProductSales[] items { get; set; }
    public bool hasProducts { get; set; }
    public string emptyTitle { get; set; }
    public string emptyHint { get; set; }
    public string note { get; set; }
}

internal sealed class ProductSales
{
    public string id { get; set; }
    public string name { get; set; }
    public string units { get; set; }
    public string net { get; set; }
    public string average { get; set; }
    public string contribution { get; set; }
    public bool archived { get; set; }
}

internal static class WorkbenchColors
{
    internal static readonly Color Canvas = Color.FromArgb(248, 250, 255);
    internal static readonly Color Ink = Color.FromArgb(23, 35, 56);
    internal static readonly Color Muted = Color.FromArgb(80, 96, 121);
    internal static readonly Color Accent = Color.FromArgb(39, 86, 216);
    internal static readonly Color Selected = Color.FromArgb(234, 241, 255);
    internal static readonly Color Hover = Color.FromArgb(243, 246, 251);
}

internal sealed class DesktopNavigation : TableLayoutPanel
{
    readonly Dictionary<string, Button> entries = new Dictionary<string, Button>();
    public event Action<string,string> Command;

    public DesktopNavigation(Icon icon)
    {
        Dock = DockStyle.Left;
        Width = 166;
        BackColor = Color.White;
        AccessibleName = "工作台导航";
        ColumnCount = 1;
        ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
        Padding = new Padding(9,10,9,10);
        var brand = new Label { Text = "  PricePilot", ForeColor = WorkbenchColors.Ink, Dock = DockStyle.Fill,
            TextAlign = ContentAlignment.MiddleLeft, Font = new Font("Segoe UI",16,FontStyle.Bold), Margin = new Padding(3,0,0,0) };
        if (icon != null) {
            using (var badge = new Icon(icon, 24, 24)) brand.Image = badge.ToBitmap();
            brand.ImageAlign = ContentAlignment.MiddleLeft;
            brand.TextAlign = ContentAlignment.MiddleRight;
            brand.Padding = new Padding(0,0,8,0);
        }
        AddRow(brand,64);
        Entry("经营访谈","interview");
        Entry("决策看板","decisions");
        Entry("经营总览","overview");
        Entry("商品比价","price-compare");
        Entry("新品定价","home");
        Entry("商品账本","products");
        Entry("试卖记录","review");
        RowStyles.Add(new RowStyle(SizeType.Percent,100));
        RowCount = RowStyles.Count;
        Entry("比价接口","price-api");
        Entry("模型接入","model-settings");
        Entry("经营设置","settings");
    }

    void AddRow(Control control, int height)
    {
        int row = RowStyles.Count;
        RowStyles.Add(new RowStyle(SizeType.Absolute,height));
        RowCount = row + 1;
        Controls.Add(control,0,row);
    }

    void Entry(string name, string key)
    {
        var b = new Button { Text=name, AccessibleName=name, Dock=DockStyle.Fill, Margin=new Padding(0,2,0,2),
            TextAlign=ContentAlignment.MiddleLeft, Padding=new Padding(15,0,0,0), FlatStyle=FlatStyle.Flat,
            BackColor=Color.White, ForeColor=WorkbenchColors.Muted, Cursor=Cursors.Hand, UseVisualStyleBackColor=false };
        b.FlatAppearance.BorderSize = 0;
        b.FlatAppearance.MouseDownBackColor = WorkbenchColors.Selected;
        b.Click += (sender,args) => {
            if (Command != null) Command(key=="model-settings" || key=="settings" ? "settings" : "navigate",key);
        };
        entries.Add(key,b);
        AddRow(b,42);
    }

    public void SelectPage(string key)
    {
        foreach (var entry in entries) {
            bool selected = entry.Key == key;
            entry.Value.BackColor = selected ? WorkbenchColors.Selected : Color.White;
            entry.Value.ForeColor = selected ? WorkbenchColors.Accent : WorkbenchColors.Muted;
            entry.Value.FlatAppearance.MouseOverBackColor = selected ? WorkbenchColors.Selected : WorkbenchColors.Hover;
        }
    }
}

internal sealed class DesktopOverview : UserControl
{
    readonly ComboBox store = Choice("筛选门店"), period = Choice("统计时间");
    readonly string[] periods = { "all","7","30" };
    readonly Label[,] metrics = new Label[4,3];
    readonly ListView list = new ListView();
    readonly Label empty = new Label(), note = new Label();
    readonly Button detail = new Button();
    OverviewData state;
    bool applying;
    public event Action<string,string> FiltersChanged;
    public event Action<string,string> Command;

    static ComboBox Choice(string name)
    {
        return new ComboBox { AccessibleName=name, DropDownStyle=ComboBoxStyle.DropDownList, IntegralHeight=true,
            Width=155, Margin=new Padding(6,4,16,0) };
    }

    static Label Caption(string text, float size, bool bold)
    {
        return new Label { Text=text, TextAlign=ContentAlignment.MiddleLeft, Dock=DockStyle.Fill,
            AutoEllipsis=true, Font=new Font("Microsoft YaHei UI",size,bold?FontStyle.Bold:FontStyle.Regular) };
    }

    public DesktopOverview()
    {
        Dock=DockStyle.Fill;
        BackColor=WorkbenchColors.Canvas;
        ForeColor=WorkbenchColors.Ink;
        AccessibleName="店铺经营总览";
        var layout = new TableLayoutPanel { Dock=DockStyle.Fill, ColumnCount=1, RowCount=7, Padding=new Padding(22,14,22,12) };
        layout.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
        foreach (int height in new[]{58,44,100,40}) layout.RowStyles.Add(new RowStyle(SizeType.Absolute,height));
        layout.RowStyles.Add(new RowStyle(SizeType.Percent,100));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute,38));
        layout.RowStyles.Add(new RowStyle(SizeType.Absolute,48));
        Controls.Add(layout);
        var title = Caption("店铺经营总览",21,true);
        title.ForeColor = WorkbenchColors.Ink;
        layout.Controls.Add(title,0,0);
        var filters = new FlowLayoutPanel { Dock=DockStyle.Fill, WrapContents=false, Margin=Padding.Empty };
        foreach (var x in new[]{new { name="门店", choice=store }, new { name="统计时间", choice=period }}) {
            filters.Controls.Add(new Label { Text=x.name, AutoSize=true, Margin=new Padding(0,8,0,0) });
            filters.Controls.Add(x.choice);
        }
        period.Items.AddRange(new[]{"全部日期","近 7 天","近 30 天"});
        layout.Controls.Add(filters,0,1);
        var cards = new TableLayoutPanel { Dock=DockStyle.Fill, ColumnCount=4,RowCount=1,Margin=Padding.Empty };
        for (int i=0;i<4;i++) {
            cards.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,25));
            var card = new TableLayoutPanel { Dock=DockStyle.Fill, ColumnCount=1, RowCount=3,
                Padding=new Padding(10,5,6,5), Margin=new Padding(0,0,i==3?0:8,0), BackColor=i==0?WorkbenchColors.Accent:Color.White };
            card.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
            card.RowStyles.Add(new RowStyle(SizeType.Percent,28));
            card.RowStyles.Add(new RowStyle(SizeType.Percent,46));
            card.RowStyles.Add(new RowStyle(SizeType.Percent,26));
            for(int j=0;j<3;j++) {
                var label=Caption("",j==1?16:j==0?10:8,j==1);
                label.ForeColor=i==0?Color.White:j==2?WorkbenchColors.Muted:WorkbenchColors.Ink;
                label.Margin=Padding.Empty;
                metrics[i,j]=label; card.Controls.Add(label,0,j);
            }
            cards.Controls.Add(card,i,0);
        }
        layout.Controls.Add(cards,0,2);
        layout.Controls.Add(Caption("商品经营明细",13,true),0,3);
        var tableArea = new Panel { Dock=DockStyle.Fill, BackColor=Color.White };
        list.AccessibleName="商品经营明细";
        list.View=View.Details; list.Dock=DockStyle.Fill; list.FullRowSelect=true; list.MultiSelect=false;
        list.HideSelection=false; list.BorderStyle=BorderStyle.FixedSingle; list.HeaderStyle=ColumnHeaderStyle.Nonclickable;
        foreach (string heading in new[]{"商品","售出件数","实收金额","实收均价","销售贡献"}) list.Columns.Add(heading);
        list.Resize += (s,e) => SizeColumns();
        list.SelectedIndexChanged += (s,e) => UpdateDetail();
        list.ItemActivate += (s,e) => OpenDetail();
        empty.Dock=DockStyle.Fill; empty.TextAlign=ContentAlignment.MiddleCenter;
        tableArea.Controls.Add(list); tableArea.Controls.Add(empty);
        layout.Controls.Add(tableArea,0,4);
        note.Dock=DockStyle.Fill; note.TextAlign=ContentAlignment.MiddleLeft; note.ForeColor=WorkbenchColors.Muted; note.AutoEllipsis=true;
        layout.Controls.Add(note,0,5);
        detail.AutoSize=true; detail.Anchor=AnchorStyles.Left; detail.Padding=new Padding(10,2,10,2);
        detail.Click += (s,e) => OpenDetail();
        layout.Controls.Add(detail,0,6);
        store.SelectedIndexChanged += Filter;
        period.SelectedIndexChanged += Filter;
    }

    void SizeColumns()
    {
        int available = Math.Max(450,list.ClientSize.Width-SystemInformation.VerticalScrollBarWidth-3);
        int col = available*17/100;
        list.Columns[0].Width=available-4*col;
        for(int i=1;i<5;i++) list.Columns[i].Width=col;
    }

    void Filter(object sender,EventArgs e)
    {
        if (!applying && state!=null && period.SelectedIndex>=0 && store.SelectedIndex>=0 && FiltersChanged!=null)
            FiltersChanged(store.SelectedIndex==0?"":(string)store.SelectedItem, periods[period.SelectedIndex]);
    }

    ProductSales SelectedSale()
    {
        return list.SelectedItems.Count==1 ? (ProductSales)list.SelectedItems[0].Tag : null;
    }

    void UpdateDetail()
    {
        if (state==null) return;
        bool noRows=state.items.Length==0;
        var item=SelectedSale();
        detail.Text=noRows?(state.hasProducts?"去记录试卖":"录入第一件商品"):"查看所选商品的记录";
        detail.Enabled=noRows || (item!=null && !item.archived);
    }

    void OpenDetail()
    {
        if (state==null || Command==null) return;
        if (state.items.Length==0) Command("navigate",state.hasProducts?"review":"home");
        else {
            var item=SelectedSale();
            if(item!=null && !item.archived) Command("records",item.id);
        }
    }

    public void Display(OverviewData data)
    {
        applying=true;
        list.BeginUpdate();
        try {
            var previous=SelectedSale();
            state=data;
            store.Items.Clear(); store.Items.Add("全部门店"); store.Items.AddRange(data.stores);
            store.SelectedIndex=string.IsNullOrEmpty(data.store)?0:Array.IndexOf(data.stores,data.store)+1;
            period.SelectedIndex=Array.IndexOf(periods,data.period);
            for(int i=0;i<4;i++) for(int j=0;j<3;j++) metrics[i,j].Text=data.metrics[i][j];
            list.Items.Clear();
            foreach (var sale in data.items) {
                var item=new ListViewItem(new[]{sale.name+(sale.archived?"（定价已删除）":""),sale.units,sale.net,sale.average,sale.contribution});
                item.Tag=sale; list.Items.Add(item);
                if(previous!=null && previous.id==sale.id) item.Selected=true;
            }
            empty.Text=data.emptyTitle+Environment.NewLine+data.emptyHint;
            empty.Visible=data.items.Length==0; list.Visible=data.items.Length!=0;
            note.Text=data.note;
            UpdateDetail(); SizeColumns();
        } finally { list.EndUpdate(); applying=false; }
    }
}
