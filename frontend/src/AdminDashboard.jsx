import React, { useState, useEffect } from "react";
import axios from "axios";
import {
  ShieldCheck,
  LogOut,
  ArrowLeft,
  Calendar,
  Clock,
  BarChart3,
  Users,
  Layers,
  RefreshCw,
  FileSpreadsheet,
  Download,
} from "lucide-react";

export default function AdminDashboard({ apiBase, token, onBack, onLogout }) {
  const [activeTab, setActiveTab] = useState("shift"); // shift | day | month | emp
  const [selectedDate, setSelectedDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [selectedMonth, setSelectedMonth] = useState(
    new Date().toISOString().slice(0, 7),
  );
  const [report, setReport] = useState({
    season: 5,
    shiftWise: [],
    dayWise: [],
    monthWise: [],
    employeeWise: [],
  });
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState("");
  const [error, setError] = useState("");

  const fetchReports = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await axios.get(`${apiBase}/api/admin/reports`, {
        params: { date: selectedDate, month: selectedMonth },
        headers: { Authorization: `Bearer ${token}` },
      });
      setReport(res.data);
    } catch (err) {
      if (err.response?.status === 401 || err.response?.status === 403) {
        onLogout();
      } else {
        setError(err.response?.data?.message || "Report load nahi ho payi");
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReports();
  }, [selectedDate, selectedMonth]);

  // Excel (CSV) ya JSON Backup Download Helper
  const handleDownload = async (type) => {
    setDownloading(type);
    setError("");
    try {
      const endpoint =
        type === "excel" ? "/api/admin/export-csv" : "/api/admin/backup";
      const ext = type === "excel" ? "csv" : "json";

      const res = await axios.get(`${apiBase}${endpoint}`, {
        headers: { Authorization: `Bearer ${token}` },
        responseType: "blob",
      });

      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute("download", `Mellbro_GatePass_${selectedDate}.${ext}`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setError("File download karne me error aaya");
    } finally {
      setDownloading("");
    }
  };

  const todayTotal = (report.shiftWise || []).reduce(
    (s, x) => s + Number(x.total || 0),
    0,
  );
  const monthTotal = (report.dayWise || []).reduce(
    (s, x) => s + Number(x.total || 0),
    0,
  );
  const seasonTotal = (report.monthWise || []).reduce(
    (s, x) => s + Number(x.total || 0),
    0,
  );

  return (
    <div className="admin-dash">
      <div className="admin-topbar">
        <button className="icon-pill" onClick={onBack} title="Back to GatePass">
          <ArrowLeft size={18} />
        </button>
        <div className="admin-title">
          <ShieldCheck size={19} color="#059669" />
          <span>Admin Analytics</span>
          <span className="mini-season">S-{report.season || 5}</span>
        </div>
        <div className="topbar-actions">
          <button className="icon-pill" onClick={fetchReports} title="Refresh">
            <RefreshCw size={16} className={loading ? "spin" : ""} />
          </button>
          <button
            className="icon-pill logout"
            onClick={onLogout}
            title="Logout"
          >
            <LogOut size={16} />
          </button>
        </div>
      </div>

      {/* KPI Summary */}
      <div className="kpi-grid">
        <div className="kpi-card emerald">
          <span>Selected Day</span>
          <strong>{todayTotal.toLocaleString("en-IN")}</strong>
        </div>
        <div className="kpi-card blue">
          <span>Selected Month</span>
          <strong>{monthTotal.toLocaleString("en-IN")}</strong>
        </div>
        <div className="kpi-card slate">
          <span>Season {report.season || 5}</span>
          <strong>{seasonTotal.toLocaleString("en-IN")}</strong>
        </div>
      </div>

      {/* Excel Export & Backup Download Buttons */}
      <div className="export-bar">
        <button
          type="button"
          className="export-btn excel"
          onClick={() => handleDownload("excel")}
          disabled={downloading === "excel"}
        >
          <FileSpreadsheet size={16} />
          {downloading === "excel" ? "Exporting..." : "Excel Export"}
        </button>
        <button
          type="button"
          className="export-btn backup"
          onClick={() => handleDownload("json")}
          disabled={downloading === "json"}
        >
          <Download size={16} />
          {downloading === "json" ? "Saving..." : "Backup Data"}
        </button>
      </div>

      {/* 4 Tabs */}
      <div className="admin-tabs four-tabs">
        <button
          className={activeTab === "shift" ? "active" : ""}
          onClick={() => setActiveTab("shift")}
        >
          <Clock size={13} /> Shift
        </button>
        <button
          className={activeTab === "day" ? "active" : ""}
          onClick={() => setActiveTab("day")}
        >
          <Calendar size={13} /> Day
        </button>
        <button
          className={activeTab === "month" ? "active" : ""}
          onClick={() => setActiveTab("month")}
        >
          <BarChart3 size={13} /> Month
        </button>
        <button
          className={activeTab === "emp" ? "active" : ""}
          onClick={() => setActiveTab("emp")}
        >
          <Users size={13} /> Staff
        </button>
      </div>

      {error && (
        <div className="admin-err" style={{ marginBottom: 12 }}>
          {error}
        </div>
      )}
      {loading && (
        <div className="dash-loading">Live report load ho rahi hai...</div>
      )}

      {/* TAB 1: SHIFT WISE */}
      {!loading && activeTab === "shift" && (
        <div className="report-card">
          <div className="filter-row">
            <label>Date:</label>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
            />
          </div>
          <div className="shift-list">
            {(report.shiftWise || []).map((item) => {
              const pct =
                todayTotal > 0
                  ? Math.round((item.total / todayTotal) * 100)
                  : 0;
              return (
                <div key={item.shift} className="shift-item">
                  <div className="shift-head">
                    <div>
                      <strong>{item.shift}</strong>
                      <small>{item.timing}</small>
                    </div>
                    <div className="shift-count">
                      {item.total} <span>({pct}%)</span>
                    </div>
                  </div>
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 2: DAY WISE */}
      {!loading && activeTab === "day" && (
        <div className="report-card">
          <div className="filter-row">
            <label>Month:</label>
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
            />
          </div>
          {!report.dayWise?.length ? (
            <div className="empty-state">Is mahine ka koi record nahi mila</div>
          ) : (
            <div className="table-wrap">
              <table className="report-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>S-1</th>
                    <th>S-2</th>
                    <th>S-3</th>
                    <th>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {report.dayWise.map((row) => (
                    <tr key={row.date}>
                      <td>{row.date}</td>
                      <td>{row.shiftA}</td>
                      <td>{row.shiftB}</td>
                      <td>{row.shiftC}</td>
                      <td>
                        <strong className="total-pill">{row.total}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: MONTH WISE */}
      {!loading && activeTab === "month" && (
        <div className="report-card">
          <div className="card-subhead">
            <Layers size={15} /> Season {report.season || 5} Monthly Summary
          </div>
          {!report.monthWise?.length ? (
            <div className="empty-state">Abhi koi monthly data nahi hai</div>
          ) : (
            <div className="month-list">
              {report.monthWise.map((m) => (
                <div key={m.month_key} className="month-row">
                  <span>{m.month_label}</span>
                  <strong>
                    {Number(m.total).toLocaleString("en-IN")} Parchi
                  </strong>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: EMPLOYEE SHIFT-WISE PRINT REPORT */}
      {!loading && activeTab === "emp" && (
        <div className="report-card">
          <div className="filter-row">
            <label>Print Date:</label>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
            />
          </div>
          {!report.employeeWise?.length ? (
            <div className="empty-state">
              Abhi kisi employee ne parchi print nahi ki hai
            </div>
          ) : (
            <div className="table-wrap">
              <table className="report-table">
                <thead>
                  <tr>
                    <th>Staff</th>
                    <th>S-1</th>
                    <th>S-2</th>
                    <th>S-3</th>
                    <th>Day</th>
                    <th>All</th>
                  </tr>
                </thead>
                <tbody>
                  {report.employeeWise.map((emp) => (
                    <tr key={emp.emp_id}>
                      <td>
                        <strong>{emp.emp_name}</strong>
                        <div style={{ fontSize: 11, color: "#64748b" }}>
                          ID: {emp.emp_id}
                        </div>
                      </td>
                      <td>{emp.shift1}</td>
                      <td>{emp.shift2}</td>
                      <td>{emp.shift3}</td>
                      <td>
                        <strong className="total-pill">
                          {emp.today_count}
                        </strong>
                      </td>
                      <td>{emp.total_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
