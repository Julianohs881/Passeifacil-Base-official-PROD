import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './index.css'
import { registerPwaServiceWorker, setupPwaInstallCapture } from './lib/pwa'

setupPwaInstallCapture()
registerPwaServiceWorker()

createRoot(document.getElementById("root")!).render(<App />);
