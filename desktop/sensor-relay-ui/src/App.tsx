import { Navigate, Route, Routes } from "react-router-dom";
import { I18nProvider } from "./lib/i18n-context";
import { Layout } from "./components/Layout";
import { ConnectionScreen } from "./screens/ConnectionScreen";
import { HomeScreen } from "./screens/HomeScreen";
import { SensorsScreen } from "./screens/SensorsScreen";
import { NewSessionScreen } from "./screens/NewSessionScreen";
import { RecordingScreen } from "./screens/RecordingScreen";
import { EndScreen } from "./screens/EndScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { DiagnosticsScreen } from "./screens/DiagnosticsScreen";

export function App() {
  return (
    <I18nProvider>
      <Layout>
        <Routes>
          <Route path="/" element={<Navigate to="/connection" replace />} />
          <Route path="/connection" element={<ConnectionScreen />} />
          <Route path="/home" element={<HomeScreen />} />
          <Route path="/sensors" element={<SensorsScreen />} />
          <Route path="/new-session" element={<NewSessionScreen />} />
          <Route path="/recording" element={<RecordingScreen />} />
          <Route path="/end" element={<EndScreen />} />
          <Route path="/settings" element={<SettingsScreen />} />
          <Route path="/diagnostics" element={<DiagnosticsScreen />} />
          <Route path="*" element={<Navigate to="/connection" replace />} />
        </Routes>
      </Layout>
    </I18nProvider>
  );
}
