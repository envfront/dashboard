import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { queryClient, router } from './router'
import './index.css'
import { applyTheme, getTheme } from './lib/theme'
import { onReauth } from './api/client'
import { reauth } from './lib/security'

applyTheme(getTheme())
onReauth(reauth.ask)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
)
