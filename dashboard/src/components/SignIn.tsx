import { useState } from "react";

import { api, setStoredAdminToken, UnauthorizedError } from "../api";

interface Props {
    onSignIn: () => void;
}

export function SignIn({ onSignIn }: Props) {
    const [token, setToken] = useState("");
    const [error, setError] = useState("");
    const [checking, setChecking] = useState(false);

    async function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        setError("");
        setChecking(true);
        setStoredAdminToken(token);
        try {
            await api.sites();
            onSignIn();
        } catch (err) {
            if (err instanceof UnauthorizedError) {
                setStoredAdminToken("");
                setError("That token is not correct.");
            } else {
                setError(err instanceof Error ? err.message : "Unable to reach Iris");
            }
            setChecking(false);
        }
    }

    return (
        <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 20 }}>
            <form className="card" onSubmit={handleSubmit} style={{ width: "100%", maxWidth: 420, padding: 24, display: "grid", gap: 14 }}>
                <h1 style={{ margin: 0, fontSize: 22 }}>Sign in to Iris</h1>
                <p className="card-subtitle" style={{ margin: 0 }}>
                    Your admin token is in the server logs. You can also open the setup link printed there.
                </p>
                {error && <div className="error-banner" role="alert">{error}</div>}
                <div>
                    <label className="field-label" htmlFor="sign-in-token">Admin token</label>
                    <input
                        id="sign-in-token"
                        type="password"
                        className="input mono"
                        autoComplete="current-password"
                        value={token}
                        onChange={(e) => setToken(e.target.value)}
                        required
                        autoFocus
                    />
                </div>
                <button type="submit" className="btn btn-primary" disabled={checking}>
                    {checking ? "Checking…" : "Sign in"}
                </button>
            </form>
        </main>
    );
}
