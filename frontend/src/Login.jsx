import React, { useState } from "react";
import axios from "axios";
import { User, Lock, LogIn, Eye, EyeOff } from "lucide-react";

export default function Login({ apiBase, onLoginSuccess }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");

    try {
      const res = await axios.post(`${apiBase}/api/auth/login`, {
        username: username.trim(),
        password: password.trim(),
      });
      localStorage.setItem("mellbro_token", res.data.token);
      localStorage.setItem("mellbro_user", JSON.stringify(res.data.user));
      onLoginSuccess(res.data.user, res.data.token);
    } catch (err) {
      setError(err.response?.data?.message || "Galat Employee ID ya Password");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-box">
        <div
          className="login-logo"
          style={{ background: "#ffffff", padding: "6px", overflow: "hidden" }}
        >
          <img
            src="/logo.png"
            alt="MellBro Sugars Logo"
            style={{ width: "100%", height: "100%", objectFit: "contain" }}
          />
        </div>
        <h1>MellBro Sugars</h1>
        <p className="login-sub">Gate Pass Portal • Season 5</p>

        <form onSubmit={handleSubmit} className="login-form" autoComplete="off">
          <div className="login-field">
            <User size={17} className="field-icon" />
            <input
              type="text"
              name="mellbro_emp_id"
              placeholder="Employee ID (ya admin)"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="off"
              readOnly
              onFocus={(e) => e.target.removeAttribute("readOnly")}
              required
            />
          </div>

          <div className="login-field">
            <Lock size={17} className="field-icon" />
            <input
              type={showPass ? "text" : "password"}
              name="mellbro_emp_pass"
              placeholder="Password (Employee ID)"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
              readOnly
              onFocus={(e) => e.target.removeAttribute("readOnly")}
              required
              style={{ paddingRight: "42px" }}
            />
            <button
              type="button"
              className="eye-btn"
              onClick={() => setShowPass((prev) => !prev)}
              title={showPass ? "Hide Password" : "Show Password"}
            >
              {showPass ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </div>

          {error && <div className="admin-err">{error}</div>}

          <button type="submit" className="login-submit" disabled={loading}>
            <LogIn size={18} />
            {loading ? "Verifying..." : "Login"}
          </button>
        </form>
      </div>
    </div>
  );
}
