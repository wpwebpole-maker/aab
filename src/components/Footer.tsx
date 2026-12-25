import { useState } from 'react';

export function Footer() {
  const [logoFailed, setLogoFailed] = useState(false);

  return (
    <footer className="bg-[#0B1220] text-slate-300 border-t border-slate-800 py-12">
      <div className="max-w-[1200px] mx-auto px-5 sm:px-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-8">
        <div className="space-y-2.5">
          <a href="#overview" className="inline-flex items-center gap-2.5">
            {!logoFailed ? (
              <img
                src="/assets/wpwebpole-full-logo.png"
                alt="WPWebpole"
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
                className="h-6 sm:h-7 w-auto object-contain"
              />
            ) : (
              <span className="font-bold text-base wp-text-gradient">WPwebpole</span>
            )}
            <span className="text-sm font-bold text-white tracking-tight">AAB</span>
          </a>
          <p className="text-xs text-slate-400">
            Browser-local ZIP to Android App Bundle packaging · 2 free ZIP downloads for new users ·
            ₹100 per ZIP afterward.
          </p>
        </div>

        <nav
          aria-label="Footer navigation"
          className="flex flex-wrap items-center gap-6 text-xs font-medium text-slate-300"
        >
          <a href="#overview" className="hover:text-white transition-colors">
            Overview
          </a>
          <a href="#how-it-works" className="hover:text-white transition-colors">
            How It Works
          </a>
          <a href="#converter" className="hover:text-white transition-colors">
            Converter
          </a>
          <a href="#specifications" className="hover:text-white transition-colors">
            Specifications
          </a>
        </nav>

        <div className="text-xs text-slate-500">
          © {new Date().getFullYear()} WPWebpole AAB
        </div>
      </div>
    </footer>
  );
}
