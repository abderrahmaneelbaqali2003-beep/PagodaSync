import { createRoot } from 'react-dom/client'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Admin } from './Admin'
import { Display } from './Display'
import './style.css'

createRoot(document.getElementById('root')!).render(
  <BrowserRouter><Routes>
    <Route path="/admin/*" element={<Admin />} />
    <Route path="/display/:code" element={<Display />} />
    <Route path="*" element={<Navigate to="/admin" replace />} />
  </Routes></BrowserRouter>,
)
