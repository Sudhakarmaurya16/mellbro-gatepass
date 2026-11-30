import React, { useState, useEffect, useRef, useCallback } from "react";
import axios from "axios";
import {
  Search,
  Printer,
  Truck,
  X,
  CheckCircle2,
  AlertCircle,
  Shield,
  LogOut,
  Upload,
  Download,
} from "lucide-react";
import Login from "./Login";
import AdminDashboard from "./AdminDashboard";
import "./App.css";

const API_BASE = import.meta.env.DEV
  ? `http://${window.location.hostname}:5003`
  : "";

function getShiftName(date = new Date()) {
  const hour = date.getHours();
  if (hour >= 5 && hour < 13) return "Shift 1"; // 05:00 - 12:59
  if (hour >= 13 && hour < 21) return "Shift 2"; // 13:00 - 20:59
  return "Shift 3"; // 21:00 - 04:59
}

export default function App() {
  const [token, setToken] = useState(
    localStorage.getItem("mellbro_token") || "",
  );
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem("mellbro_user");
    return saved ? JSON.parse(saved) : null;
  });

  const [showAdmin, setShowAdmin] = useState(() => {
    const saved = localStorage.getItem("mellbro_user");
    return saved ? JSON.parse(saved)?.role === "admin" : false;
  });

  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [selected, setSelected] = useState(null);
  const [serialNo, setSerialNo] = useState(null);
  const [loading, setLoading] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [error, setError] = useState("");
  const [now, setNow] = useState(new Date());

  const fileInputRef = useRef(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const fetchNextSerial = useCallback(async () => {
    if (!token) return;
    try {
      const res = await axios.get(`${API_BASE}/api/parchi/next-serial`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.data?.next_serial) {
        setSerialNo(res.data.next_serial);
      }
    } catch {
      // ignore preview error
    }
  }, [token]);

  useEffect(() => {
    if (token && user && !showAdmin) {
      fetchNextSerial();
    }
  }, [token, user, showAdmin, selected, fetchNextSerial]);

  const handleLogout = () => {
    localStorage.removeItem("mellbro_token");
    localStorage.removeItem("mellbro_user");
    setToken("");
    setUser(null);
    setShowAdmin(false);
  };

  if (!token || !user) {
    return (
      <div className="app-shell">
        <Login
          apiBase={API_BASE}
          onLoginSuccess={(u, t) => {
            setUser(u);
            setToken(t);
            setShowAdmin(u.role === "admin");
          }}
        />
      </div>
    );
  }

  if (showAdmin && user.role === "admin") {
    return (
      <div className="app-shell">
        <AdminDashboard
          apiBase={API_BASE}
          token={token}
          onBack={() => setShowAdmin(false)}
          onLogout={handleLogout}
        />
      </div>
    );
  }

  const dateStr = now.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  const timeStr = now.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const currentShift = getShiftName(now);

  // Excel Import Handler
  const handleImportExcel = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setImporting(true);
    setError("");
    setStatusMsg("");

    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await axios.post(
        `${API_BASE}/api/vehicles/import`,
        formData,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "multipart/form-data",
          },
        },
      );
      setStatusMsg(res.data.message);
    } catch (err) {
      setError(
        err.response?.data?.message || "Excel import karne me error aaya",
      );
    } finally {
      setImporting(false);
      e.target.value = "";
    }
  };

  // Excel Export Handler
  const handleExportExcel = async () => {
    setError("");
    try {
      const res = await axios.get(`${API_BASE}/api/vehicles/export`, {
        headers: { Authorization: `Bearer ${token}` },
        responseType: "blob",
      });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement("a");
      link.href = url;
      link.setAttribute(
        "download",
        `Mellbro_Vehicles_${new Date().toISOString().slice(0, 10)}.xlsx`,
      );
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      setError("Excel export karne me error aaya");
    }
  };

  const handleSearch = async (e) => {
    e.preventDefault();
    if (!query.trim()) return;

    setLoading(true);
    setError("");
    setStatusMsg("");
    setSelected(null);

    try {
      const res = await axios.get(`${API_BASE}/api/parchi/search`, {
        params: { q: query.trim() },
        headers: { Authorization: `Bearer ${token}` },
      });
      const list = res.data.data || [];
      setResults(list);
      if (list.length === 1) setSelected(list[0]);
    } catch (err) {
      if (err.response?.status === 401 || err.response?.status === 403) {
        handleLogout();
      } else {
        setResults([]);
        setError(
          err.response?.data?.message || "Server se connect nahi ho paya",
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const handleClear = () => {
    setQuery("");
    setResults([]);
    setSelected(null);
    setError("");
  };

  const handlePrint = async () => {
    if (!selected || printing) return;

    setPrinting(true);
    setError("");

    const printNow = new Date();
    const pShift = getShiftName(printNow);
    const pDate = printNow.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
    const pTime = printNow.toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });

    let confirmedSerial = serialNo || 1;
    try {
      const res = await axios.post(
        `${API_BASE}/api/parchi/log-print`,
        {
          ts_code: selected.ts_code,
          veh_type: selected.veh_type,
          veh_no: selected.veh_no,
        },
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (res.data?.serial_no) {
        confirmedSerial = res.data.serial_no;
        setSerialNo(confirmedSerial);
      }
    } catch (err) {
      console.error("Log error:", err);
    }

    const slip = [
      "        MELLBRO SUGARS",
      "          GATE ENTRY",
      "--------------------------------",
      `Token No.   : ${confirmedSerial}`,
      `1. TS Code  : ${selected.ts_code || "-"}`,
      `2. Veh Type : ${selected.veh_type || "-"}`,
      `3. Veh No   : ${selected.veh_no || "-"}`,
      `4. Date     : ${pDate}`,
      `5. Time     : ${pTime}`,
      `6. Shift    : ${pShift}`,
      "--------------------------------",
      `By: ${user.name} (${user.emp_id})`,
      "\n\n\n",
    ].join("\n");

    const isAndroid = /Android/i.test(navigator.userAgent);
    if (isAndroid) {
      const base64Slip = btoa(unescape(encodeURIComponent(slip)));
      window.location.href = `rawbt:base64,${base64Slip}`;
      setSerialNo(confirmedSerial + 1);
      setPrinting(false);
    } else {
      setTimeout(() => {
        window.print();
        setSerialNo(confirmedSerial + 1);
        setPrinting(false);
      }, 100);
    }
  };

  return (
    <div className="app-shell">
      <header className="app-header no-print">
        <div className="header-brand">
          <div className="brand-icon">
            <Truck size={22} />
          </div>
          <div className="brand-text">
            <h1 className="brand-title">MellBro Sugars</h1>
            <div className="brand-sub-row">
              <span className="brand-subtitle">Gate Pass</span>
              <span className="season-badge">Season 5 • {currentShift}</span>
            </div>
          </div>
        </div>

        <div className="header-right">
          <div className="header-actions">
            {user.role === "admin" && (
              <button
                type="button"
                className="admin-trigger-btn"
                onClick={() => setShowAdmin(true)}
              >
                <Shield size={13} /> Admin
              </button>
            )}
            <button
              type="button"
              className="admin-trigger-btn"
              onClick={handleLogout}
              title="Logout"
            >
              <LogOut size={13} />
            </button>
          </div>
          <div className="header-user">
            {user.name} ({user.emp_id})
          </div>
        </div>
      </header>

      <main className="app-main">
        {/* Import & Export Excel Bar */}
        <div className="export-bar no-print">
          <input
            type="file"
            ref={fileInputRef}
            accept=".xlsx,.xls,.csv"
            style={{ display: "none" }}
            onChange={handleImportExcel}
          />
          <button
            type="button"
            className="export-btn excel"
            onClick={() => fileInputRef.current?.click()}
            disabled={importing}
          >
            <Upload size={15} />
            {importing ? "Importing..." : "Import Excel"}
          </button>
          <button
            type="button"
            className="export-btn backup"
            onClick={handleExportExcel}
          >
            <Download size={15} />
            Export Excel
          </button>
        </div>

        {statusMsg && (
          <div className="alert-success no-print">
            <CheckCircle2 size={17} />
            <span>{statusMsg}</span>
          </div>
        )}

        <form onSubmit={handleSearch} className="search-card no-print">
          <label className="search-label">
            TS Code ya Vehicle No se search karein
          </label>
          <div className="search-row">
            <div className="input-wrap">
              <Search size={18} className="input-icon" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Ex: TS1203 ya KA09TA1017"
                autoFocus
              />
              {query && (
                <button
                  type="button"
                  className="clear-btn"
                  onClick={handleClear}
                >
                  <X size={16} />
                </button>
              )}
            </div>
            <button type="submit" className="search-btn" disabled={loading}>
              {loading ? "..." : "Search"}
            </button>
          </div>
        </form>

        {error && (
          <div className="alert-error no-print">
            <AlertCircle size={18} />
            <span>{error}</span>
          </div>
        )}

        {results.length > 1 && !selected && (
          <div className="results-section no-print">
            <p className="section-title">
              {results.length} records mile — select karein:
            </p>
            <div className="results-list">
              {results.map((item, idx) => (
                <button
                  key={idx}
                  type="button"
                  className="result-item"
                  onClick={() => setSelected(item)}
                >
                  <div>
                    <div className="res-code">TS: {item.ts_code}</div>
                    <div className="res-veh">{item.veh_no || "No Veh No"}</div>
                  </div>
                  <span className="res-type">{item.veh_type || "-"}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {selected && (
          <div className="parchi-wrapper">
            <div className="parchi-paper">
              <div className="parchi-head">
                <div className="parchi-company">MELLBRO SUGARS</div>
                <div className="parchi-sub">GATE - ENTRY</div>
              </div>
              <div className="parchi-divider" />
              <div className="parchi-rows">
                <div className="parchi-row">
                  <span>Token No.</span>
                  <strong>{serialNo ?? "..."}</strong>
                </div>
                <div className="parchi-row">
                  <span>1. TS Code</span>
                  <strong>{selected.ts_code || "-"}</strong>
                </div>
                <div className="parchi-row">
                  <span>2. Veh Type</span>
                  <strong>{selected.veh_type || "-"}</strong>
                </div>
                <div className="parchi-row">
                  <span>3. Veh No</span>
                  <strong>{selected.veh_no || "-"}</strong>
                </div>
                <div className="parchi-row">
                  <span>4. Date</span>
                  <strong>{dateStr}</strong>
                </div>
                <div className="parchi-row">
                  <span>5. Time</span>
                  <strong>{timeStr}</strong>
                </div>
                <div className="parchi-row">
                  <span>6. Shift</span>
                  <strong>{currentShift}</strong>
                </div>
              </div>
              <div className="parchi-divider" />
              <div className="parchi-footer">
                <CheckCircle2 size={14} /> Operator: {user.name} ({user.emp_id})
              </div>
            </div>

            <div className="action-buttons no-print">
              <button
                type="button"
                className="print-btn"
                onClick={handlePrint}
                disabled={printing}
              >
                <Printer size={20} />{" "}
                {printing ? "Printing..." : "Print Parchi"}
              </button>
              {results.length > 1 && (
                <button
                  type="button"
                  className="back-btn"
                  onClick={() => setSelected(null)}
                >
                  Back to List
                </button>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
