const express = require("express");
const cors = require("cors");
const jwt = require("jsonwebtoken");
const fs = require("fs");
const path = require("path");
const multer = require("multer");
const XLSX = require("xlsx");
require("dotenv").config();

const app = express();
app.use(cors());
app.use(express.json());

const upload = multer({ storage: multer.memoryStorage() });
const uploadVehImage = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB max
  fileFilter: (req, file, cb) => {
    if (file.mimetype && file.mimetype.startsWith("image/")) {
      cb(null, true);
    } else {
      cb(new Error("Only image files are allowed"));
    }
  },
});

const DEFAULT_SEASON = parseInt(process.env.SEASON_ID, 10) || 5;
const LOG_FILE = path.join(__dirname, "print_logs.json");
const VEHICLES_FILE = path.join(__dirname, "vehicles.json");
const EMPLOYEES_FILE = path.join(__dirname, "employees.json");
const UPLOADS_ROOT = path.join(__dirname, "uploads");
const VEHICLE_UPLOADS_DIR = path.join(UPLOADS_ROOT, "vehicles");
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

// Ensure uploads/vehicles folder exists
fs.mkdirSync(VEHICLE_UPLOADS_DIR, { recursive: true });

// Serve saved vehicle images statically
app.use("/uploads", express.static(UPLOADS_ROOT));

// Default Employees (auto-created if employees.json does not exist)
const DEFAULT_EMPLOYEES = [{ emp_id: "2629", emp_name: "SUDHAKAR MAURYA" }];

// ================= HELPERS (IST Timezone Safe for Local & Render) =================
function getLocalDateStr(d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
  }).format(d); // YYYY-MM-DD
}

function getCurrentShift(d = new Date()) {
  const hour =
    Number(
      new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit",
        hour12: false,
      }).format(d),
    ) % 24;

  if (hour >= 5 && hour < 13) return 1; // Shift 1: 05:00 - 12:59
  if (hour >= 13 && hour < 21) return 2; // Shift 2: 13:00 - 20:59
  return 3; // Shift 3: 21:00 - 04:59
}

function formatMonthLabel(monthKey) {
  const [y, m] = monthKey.split("-");
  const date = new Date(Number(y), Number(m) - 1, 1);
  return date.toLocaleDateString("en-IN", { month: "short", year: "numeric" });
}

function readJson(filePath, fallback = []) {
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, JSON.stringify(fallback, null, 2));
    return fallback;
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
}

// Season-wise Next Token / Serial Number (Start to End of Season: 1, 2, 3...)
function getNextSerialNo(logs, season = DEFAULT_SEASON) {
  const seasonLogs = logs.filter(
    (l) => !l.season || Number(l.season) === Number(season),
  );
  let maxSerial = 0;
  seasonLogs.forEach((l) => {
    const s = Number(l.serial_no) || 0;
    if (s > maxSerial) maxSerial = s;
  });
  return Math.max(maxSerial, seasonLogs.length) + 1;
}

// 24-Hour Vehicle Lock Helper (Same vehicle can generate next Gate Pass only after 24 hours)
function get24HourLockInfo(logs, ts_code, veh_no, season = DEFAULT_SEASON) {
  const normTs = String(ts_code || "")
    .trim()
    .toUpperCase();
  const normVeh = String(veh_no || "")
    .trim()
    .toUpperCase();

  let latestLog = null;
  let latestMs = 0;

  logs.forEach((l) => {
    if (l.season && Number(l.season) !== Number(season)) return;
    const lTs = String(l.ts_code || "")
      .trim()
      .toUpperCase();
    const lVeh = String(l.veh_no || "")
      .trim()
      .toUpperCase();

    const isSame =
      (normTs && lTs === normTs) ||
      (normVeh &&
        normVeh !== "NP" &&
        normVeh !== "NO-PASSING" &&
        normVeh !== "NOPASSING" &&
        lVeh === normVeh);

    if (!isSame) return;

    const tsMs =
      Number(l.timestamp_ms) ||
      (l.date && l.time
        ? new Date(`${l.date}T${l.time}:00+05:30`).getTime()
        : 0);

    if (tsMs > latestMs) {
      latestMs = tsMs;
      latestLog = l;
    }
  });

  if (!latestLog || !latestMs) return { locked_24h: false };

  const diffMs = Date.now() - latestMs;
  if (diffMs < TWENTY_FOUR_HOURS_MS) {
    const remMs = TWENTY_FOUR_HOURS_MS - diffMs;
    const totalRemMins = Math.ceil(remMs / (60 * 1000));
    const remHrs = Math.floor(totalRemMins / 60);
    const remMins = totalRemMins % 60;

    const nextDateObj = new Date(latestMs + TWENTY_FOUR_HOURS_MS);
    const nextAllowedDate = getLocalDateStr(nextDateObj);
    const nextAllowedTime = nextDateObj.toLocaleTimeString("en-GB", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });

    return {
      locked_24h: true,
      last_token_no: latestLog.serial_no || "-",
      last_print_time: `${latestLog.date} ${latestLog.time}`,
      remaining_text: `${remHrs}h ${remMins}m`,
      next_allowed_time: `${nextAllowedDate} ${nextAllowedTime}`,
    };
  }

  return { locked_24h: false };
}

// Middleware: Logged-in User
function verifyToken(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res
      .status(401)
      .json({ message: "Login required / ಲಾಗಿನ್ ಅಗತ್ಯವಿದೆ" });
  }
  try {
    req.user = jwt.verify(authHeader.split(" ")[1], process.env.JWT_SECRET);
    next();
  } catch {
    return res.status(403).json({
      message:
        "Session expired, please login again / ಸೆಷನ್ ಮುಗಿದಿದೆ, ಮತ್ತೆ ಲಾಗಿನ್ ಮಾಡಿ",
    });
  }
}

// Middleware: Admin Only
function verifyAdmin(req, res, next) {
  verifyToken(req, res, () => {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        message: "Admin access only / ಅಡ್ಮಿನ್ ಮಾತ್ರ ಪ್ರವೇಶಿಸಬಹುದು",
      });
    }
    next();
  });
}

// ================= API ROUTES =================

// 1. Health Check
app.get("/api/health", (req, res) => {
  const vehicles = readJson(VEHICLES_FILE, []);
  const logs = readJson(LOG_FILE, []);
  res.json({
    status: "Live (JSON Mode)",
    app: "MellBro Sugars Gate Pass API",
    season: DEFAULT_SEASON,
    currentShift: getCurrentShift(),
    totalVehicles: vehicles.length,
    nextSerialNo: getNextSerialNo(logs, DEFAULT_SEASON),
  });
});

// 2. Unified Login (Employee: Username = EMP ID & Password = EMP ID | Admin: from .env)
app.post("/api/auth/login", (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({
      message:
        "Enter both Employee ID and Password / ಉದ್ಯೋಗಿ ಐಡಿ ಮತ್ತು ಪಾಸ್‌ವರ್ಡ್ ಎರಡನ್ನೂ ನಮೂದಿಸಿ",
    });
  }

  const inputUser = String(username).trim();
  const inputPass = String(password).trim();

  // Admin Check
  const adminUser = (process.env.ADMIN_USER || "admin").toLowerCase();
  const adminPass = process.env.ADMIN_PASS || "mellbro@2026";

  if (inputUser.toLowerCase() === adminUser && inputPass === adminPass) {
    const token = jwt.sign(
      { emp_id: "ADMIN", name: "Factory Admin", role: "admin" },
      process.env.JWT_SECRET,
      { expiresIn: "12h" },
    );
    return res.json({
      success: true,
      token,
      user: { emp_id: "ADMIN", name: "Factory Admin", role: "admin" },
    });
  }

  // Employee Check (Username = EMP ID and Password = EMP ID)
  const employees = readJson(EMPLOYEES_FILE, DEFAULT_EMPLOYEES);
  const emp = employees.find(
    (e) =>
      String(e.emp_id).trim() === inputUser &&
      String(e.emp_id).trim() === inputPass,
  );

  if (!emp) {
    return res.status(401).json({
      message:
        "Invalid Employee ID or Password / ತಪ್ಪಾದ ಉದ್ಯೋಗಿ ಐಡಿ ಅಥವಾ ಪಾಸ್‌ವರ್ಡ್",
    });
  }

  const token = jwt.sign(
    { emp_id: emp.emp_id, name: emp.emp_name, role: "employee" },
    process.env.JWT_SECRET,
    { expiresIn: "12h" },
  );

  res.json({
    success: true,
    token,
    user: { emp_id: emp.emp_id, name: emp.emp_name, role: "employee" },
  });
});

// 3. Parchi Search API (from vehicles.json + 24-Hour Lock Status)
app.get("/api/parchi/search", verifyToken, (req, res) => {
  const { q } = req.query;
  if (!q || !q.trim()) {
    return res.status(400).json({
      message: "Enter TS Code or Vehicle No / TS ಕೋಡ್ ಅಥವಾ ವಾಹನ ಸಂಖ್ಯೆ ನಮೂದಿಸಿ",
    });
  }

  const searchVal = q.trim().toLowerCase();
  const vehicles = readJson(VEHICLES_FILE, []);

  if (vehicles.length === 0) {
    return res.status(404).json({
      message:
        "No vehicle data found — import Excel first / ವಾಹನ ಡೇಟಾ ಇಲ್ಲ — ಮೊದಲು ಎಕ್ಸೆಲ್ ಆಮದು ಮಾಡಿ",
    });
  }

  const matched = vehicles
    .filter(
      (v) =>
        String(v.ts_code || "")
          .toLowerCase()
          .includes(searchVal) ||
        String(v.veh_no || "")
          .toLowerCase()
          .includes(searchVal),
    )
    .slice(0, 20);

  if (matched.length === 0) {
    return res
      .status(404)
      .json({ message: "No record found / ಯಾವುದೇ ದಾಖಲೆ ಸಿಗಲಿಲ್ಲ" });
  }

  const logs = readJson(LOG_FILE, []);
  const enriched = matched.map((v) => ({
    ...v,
    ...get24HourLockInfo(logs, v.ts_code, v.veh_no, DEFAULT_SEASON),
  }));

  res.json({ success: true, data: enriched });
});

// 3.5 Next Token / Serial Number Preview API
app.get("/api/parchi/next-serial", verifyToken, (req, res) => {
  const logs = readJson(LOG_FILE, []);
  const nextSerial = getNextSerialNo(logs, DEFAULT_SEASON);
  res.json({ success: true, next_serial: nextSerial, season: DEFAULT_SEASON });
});

// 4. Import Excel (.xlsx / .xls / .csv) -> Auto Header Detect & Merge in vehicles.json
app.post(
  "/api/vehicles/import",
  verifyToken,
  upload.single("file"),
  (req, res) => {
    if (!req.file) {
      return res.status(400).json({
        message: "No Excel file selected / ಯಾವುದೇ ಎಕ್ಸೆಲ್ ಫೈಲ್ ಆಯ್ಕೆ ಮಾಡಿಲ್ಲ",
      });
    }

    try {
      const workbook = XLSX.read(req.file.buffer, { type: "buffer" });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json(sheet, {
        header: 1,
        defval: "",
      });

      let headerIdx = rawRows.findIndex((r) =>
        r.some((cell) => /t-?code|ts\s?code|veh/i.test(String(cell))),
      );
      if (headerIdx === -1) headerIdx = 0;

      const headers = (rawRows[headerIdx] || []).map((h) =>
        String(h)
          .trim()
          .toLowerCase()
          .replace(/[\s_-]+/g, ""),
      );
      const dataRows = rawRows.slice(headerIdx + 1);

      if (!dataRows.length) {
        return res.status(400).json({
          message: "Excel file is empty / ಎಕ್ಸೆಲ್ ಫೈಲ್ ಖಾಲಿಯಾಗಿದೆ",
        });
      }

      const existing = readJson(VEHICLES_FILE, []);
      const map = new Map();
      existing.forEach((item) => {
        const key = `${String(item.ts_code).toUpperCase()}_${String(item.veh_no).toUpperCase()}`;
        map.set(key, item);
      });

      let addedCount = 0;
      let updatedCount = 0;

      dataRows.forEach((row) => {
        const normalized = {};
        headers.forEach((h, i) => {
          if (h) normalized[h] = String(row[i] ?? "").trim();
        });

        const ts_code =
          normalized.tcode ||
          normalized.tscode ||
          normalized.tsno ||
          normalized.trnregcode ||
          normalized.code ||
          "";
        const veh_no = (
          normalized.vehicleno ||
          normalized.vehno ||
          normalized.vehiclenumber ||
          normalized.trnregvehno ||
          ""
        ).replace(/\s+/g, "");
        const veh_type =
          normalized.vehiclestype ||
          normalized.vehicletype ||
          normalized.vehtype ||
          normalized.vehtypdesc ||
          normalized.type ||
          "-";
        const t_name = normalized.tname || normalized.transportername || "";

        if (!ts_code && !veh_no) return;

        const key = `${ts_code.toUpperCase()}_${veh_no.toUpperCase()}`;
        const record = { ts_code, veh_type, veh_no, t_name };
        if (map.has(key)) {
          map.set(key, record);
          updatedCount++;
        } else {
          map.set(key, record);
          addedCount++;
        }
      });

      const mergedList = Array.from(map.values());
      writeJson(VEHICLES_FILE, mergedList);

      res.json({
        success: true,
        message: `${addedCount} new records added (${updatedCount} updated). Total: ${mergedList.length}`,
        added: addedCount,
        updated: updatedCount,
        total: mergedList.length,
      });
    } catch (err) {
      console.error("Excel Import Error:", err);
      res.status(500).json({
        message:
          "Error reading Excel file / ಎಕ್ಸೆಲ್ ಫೈಲ್ ಓದುವಲ್ಲಿ ದೋಷ ಉಂಟಾಗಿದೆ",
      });
    }
  },
);

// 5. Export vehicles.json -> Excel (.xlsx) Download
app.get("/api/vehicles/export", verifyToken, (req, res) => {
  const vehicles = readJson(VEHICLES_FILE, []);
  const formatted = vehicles.map((v) => ({
    "TS Code": v.ts_code || "",
    "Veh Type": v.veh_type || "",
    "Veh No": v.veh_no || "",
    "T-Name": v.t_name || "",
  }));

  const ws = XLSX.utils.json_to_sheet(formatted);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Vehicles");

  const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  const fileName = `Mellbro_Vehicles_${getLocalDateStr()}.xlsx`;

  res.setHeader(
    "Content-Type",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
  res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
  res.send(buffer);
});

// 6. Security Parchi Print Log Save + Vehicle Image Save + 24-Hour Lock + Auto Season Token No
app.post("/api/parchi/log-print", verifyToken, (req, res) => {
  uploadVehImage.single("vehicle_image")(req, res, (uploadErr) => {
    if (uploadErr) {
      return res.status(400).json({
        message:
          uploadErr.message ||
          "Invalid vehicle photo / ಮಾನ್ಯವಾದ ವಾಹನದ ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ",
      });
    }

    if (!req.file) {
      return res.status(400).json({
        message:
          "Vehicle photo is required before printing / ಪ್ರಿಂಟ್ ಮಾಡುವ ಮೊದಲು ವಾಹನದ ಫೋಟೋ ಅಗತ್ಯವಿದೆ",
      });
    }

    try {
      const { ts_code, veh_type, veh_no } = req.body;
      const now = new Date();
      const dateStr = getLocalDateStr(now);

      const logs = readJson(LOG_FILE, []);

      // 24-Hour Lock Check (before saving image to disk)
      const lockInfo = get24HourLockInfo(logs, ts_code, veh_no, DEFAULT_SEASON);
      if (lockInfo.locked_24h) {
        return res.status(429).json({
          message: `Gate Pass already generated (Token #${lockInfo.last_token_no}). Next pass available after ${lockInfo.remaining_text} (${lockInfo.next_allowed_time}). / ಈ ವಾಹನಕ್ಕೆ ಈಗಾಗಲೇ ಗೇಟ್ ಪಾಸ್ ನೀಡಲಾಗಿದೆ (ಟೋಕನ್ #${lockInfo.last_token_no}). ಮುಂದಿನ ಪಾಸ್ ${lockInfo.remaining_text} ನಂತರ ಲಭ್ಯ.`,
          ...lockInfo,
        });
      }

      const serial_no = getNextSerialNo(logs, DEFAULT_SEASON);

      // Save vehicle image to uploads/vehicles/
      const safeId = String(ts_code || veh_no || "VEH")
        .trim()
        .replace(/[^a-zA-Z0-9_-]/g, "");
      const ext =
        path.extname(req.file.originalname || "").toLowerCase() || ".jpg";
      const fileName = `token_${serial_no}_${safeId}_${Date.now()}${ext}`;
      const fullPath = path.join(VEHICLE_UPLOADS_DIR, fileName);
      fs.writeFileSync(fullPath, req.file.buffer);
      const imageUrl = `/uploads/vehicles/${fileName}`;

      logs.push({
        serial_no,
        timestamp_ms: now.getTime(),
        season: DEFAULT_SEASON,
        shift_id: getCurrentShift(now),
        emp_id: req.user.emp_id,
        emp_name: req.user.name,
        ts_code: ts_code || "-",
        veh_type: veh_type || "-",
        veh_no: veh_no || "-",
        vehicle_image: imageUrl,
        date: dateStr,
        month: dateStr.slice(0, 7),
        time: now.toLocaleTimeString("en-GB", {
          timeZone: "Asia/Kolkata",
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }),
      });
      writeJson(LOG_FILE, logs);

      res.json({ success: true, serial_no, vehicle_image: imageUrl });
    } catch (err) {
      console.error("Log Print Error:", err);
      res.status(500).json({
        message:
          "Error saving print log & photo / ಪ್ರಿಂಟ್ ಲಾಗ್ ಮತ್ತು ಫೋಟೋ ಉಳಿಸುವಲ್ಲಿ ದೋಷ",
      });
    }
  });
});

// 7. Admin Reports API
app.get("/api/admin/reports", verifyAdmin, (req, res) => {
  const selectedDate = req.query.date || getLocalDateStr();
  const selectedMonth = req.query.month || selectedDate.slice(0, 7);

  try {
    const allLogs = readJson(LOG_FILE, []).filter(
      (log) => !log.season || Number(log.season) === DEFAULT_SEASON,
    );

    const shiftMap = { 1: 0, 2: 0, 3: 0 };
    allLogs.forEach((log) => {
      if (log.date === selectedDate) {
        const sId = log.shift_id || 1;
        if (shiftMap[sId] !== undefined) shiftMap[sId] += 1;
      }
    });

    const shiftWise = [
      { shift: "Shift 1", timing: "05:00 - 12:59", total: shiftMap[1] },
      { shift: "Shift 2", timing: "13:00 - 20:59", total: shiftMap[2] },
      { shift: "Shift 3", timing: "21:00 - 04:59", total: shiftMap[3] },
    ];

    const dayMap = {};
    allLogs.forEach((log) => {
      if (log.month === selectedMonth) {
        if (!dayMap[log.date]) {
          dayMap[log.date] = {
            date: log.date,
            shiftA: 0,
            shiftB: 0,
            shiftC: 0,
            total: 0,
          };
        }
        const sId = log.shift_id || 1;
        if (sId === 1) dayMap[log.date].shiftA += 1;
        else if (sId === 2) dayMap[log.date].shiftB += 1;
        else dayMap[log.date].shiftC += 1;
        dayMap[log.date].total += 1;
      }
    });

    const dayWise = Object.values(dayMap).sort((a, b) =>
      b.date.localeCompare(a.date),
    );

    const monthMap = {};
    allLogs.forEach((log) => {
      if (!log.month) return;
      if (!monthMap[log.month]) {
        monthMap[log.month] = {
          month_key: log.month,
          month_label: formatMonthLabel(log.month),
          total: 0,
        };
      }
      monthMap[log.month].total += 1;
    });

    const monthWise = Object.values(monthMap).sort((a, b) =>
      b.month_key.localeCompare(a.month_key),
    );

    const empSummary = {};
    allLogs.forEach((log) => {
      if (!empSummary[log.emp_id]) {
        empSummary[log.emp_id] = {
          emp_id: log.emp_id,
          emp_name: log.emp_name,
          shift1: 0,
          shift2: 0,
          shift3: 0,
          today_count: 0,
          total_count: 0,
        };
      }
      empSummary[log.emp_id].total_count += 1;
      if (log.date === selectedDate) {
        empSummary[log.emp_id].today_count += 1;
        const sId = log.shift_id || 1;
        if (sId === 1) empSummary[log.emp_id].shift1 += 1;
        else if (sId === 2) empSummary[log.emp_id].shift2 += 1;
        else empSummary[log.emp_id].shift3 += 1;
      }
    });

    res.json({
      success: true,
      season: DEFAULT_SEASON,
      shiftWise,
      dayWise,
      monthWise,
      employeeWise: Object.values(empSummary).sort(
        (a, b) =>
          b.today_count - a.today_count || b.total_count - a.total_count,
      ),
    });
  } catch (err) {
    console.error("Report Error:", err);
    res.status(500).json({
      message: "Error fetching report / ವರದಿ ಪಡೆಯುವಲ್ಲಿ ದೋಷ ಉಂಟಾಗಿದೆ",
    });
  }
});

// 8. Admin Print Logs Excel (CSV) Export (with Token No & Vehicle Photo Path)
app.get("/api/admin/export-csv", verifyAdmin, (req, res) => {
  const logs = readJson(LOG_FILE, []).filter(
    (log) => !log.season || Number(log.season) === DEFAULT_SEASON,
  );
  const headers = [
    "Token No",
    "Date",
    "Time (24H)",
    "Shift",
    "TS Code",
    "Vehicle Type",
    "Vehicle No",
    "Employee ID",
    "Employee Name",
    "Vehicle Photo",
    "Season",
  ];
  const escapeCsv = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;
  const rows = logs.map((l, idx) =>
    [
      escapeCsv(l.serial_no || idx + 1),
      escapeCsv(l.date),
      escapeCsv(l.time),
      escapeCsv(`Shift ${l.shift_id || 1}`),
      escapeCsv(l.ts_code),
      escapeCsv(l.veh_type),
      escapeCsv(l.veh_no),
      escapeCsv(l.emp_id),
      escapeCsv(l.emp_name),
      escapeCsv(l.vehicle_image || ""),
      escapeCsv(l.season || DEFAULT_SEASON),
    ].join(","),
  );
  const csvContent = "\uFEFF" + [headers.join(","), ...rows].join("\n");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="Mellbro_Logs_${getLocalDateStr()}.csv"`,
  );
  res.send(csvContent);
});

// 9. Admin JSON Backup
app.get("/api/admin/backup", verifyAdmin, (req, res) => {
  const logs = readJson(LOG_FILE, []);
  res.setHeader("Content-Type", "application/json");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="Mellbro_Backup_${getLocalDateStr()}.json"`,
  );
  res.send(JSON.stringify(logs, null, 2));
});

// ================= SERVE FRONTEND BUILD (PRODUCTION) =================
const frontendDist = path.join(__dirname, "../frontend/dist");
if (fs.existsSync(frontendDist)) {
  app.use(express.static(frontendDist));
  app.use((req, res) => {
    res.sendFile(path.join(frontendDist, "index.html"));
  });
}

const PORT = process.env.PORT || 5003;
app.listen(PORT, "0.0.0.0", () => {
  console.log(
    `MellBro GatePass API (JSON Mode - Season ${DEFAULT_SEASON}) running on http://localhost:${PORT}`,
  );
});
