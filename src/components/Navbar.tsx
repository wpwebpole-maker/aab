import { useState } from 'react';
import { Menu, X } from 'lucide-react';

interface NavbarProps {
  onJumpToUpload: () => void;
}

export function Navbar({ onJumpToUpload }: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);

  const navItems = [
    { label: 'Overview', href: '#overview' },
    { label: 'How It Works', href: '#how-it-works' },
    { label: 'Converter', href: '#converter' },
    { label: 'Specifications', href: '#specifications' },
  ];

  const handleAction = () => {
    setMobileOpen(false);
    onJumpToUpload();
  };

  return (
    <header className="sticky top-0 z-40 bg-white/90 backdrop-blur-md border-b border-slate-200/80">
      <div className="max-w-[1200px] mx-auto px-5 sm:px-8 h-[70px] flex items-center justify-between gap-8">
        {/* Zone 1: Clean single-line brand lockup using full transparent WPwebpole logo */}
        <a
          href="#overview"
          className="flex items-center gap-2 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0052FF] rounded"
        >
          {!logoFailed ? (
            <img
              src="/assets/wpwebpole-full-logo.png"
              alt="WPWebpole"
              referrerPolicy="no-referrer"
              onError={() => setLogoFailed(true)}
              className="h-7 sm:h-8 w-auto object-contain select-none"
            />
          ) : (
            <span className="font-bold text-lg tracking-tight wp-text-gradient">
              WPwebpole
            </span>
          )}
          <span className="text-[15px] font-bold tracking-tight text-slate-900">
            AAB
          </span>
        </a>

        {/* Zone 2: 4 concise single-line text navigation links */}
        <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-8">
          {navItems.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="text-sm font-medium text-slate-600 hover:text-slate-950 transition-colors duration-150 whitespace-nowrap shrink-0 py-1 border-b-2 border-transparent hover:border-[#0082D6]"
            >
              {item.label}
            </a>
          ))}
        </nav>

        {/* Zone 3: Single primary action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleAction}
            className="hidden sm:inline-flex items-center justify-center px-5 py-2.5 text-sm font-semibold text-white wp-gradient wp-gradient-hover active:scale-[0.98] rounded-lg shadow-[0_6px_18px_-6px_rgba(0,82,255,0.45)] transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0052FF]"
          >
            Upload ZIP
          </button>

          <button
            type="button"
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((prev) => !prev)}
            className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile navigation drawer */}
      {mobileOpen && (
        <div className="md:hidden border-t border-slate-200 bg-white px-5 py-4 space-y-3">
          <nav className="flex flex-col space-y-2">
            {navItems.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className="py-2 text-sm font-medium text-slate-700 hover:text-[#0052FF] transition-colors"
              >
                {item.label}
              </a>
            ))}
          </nav>
          <button
            type="button"
            onClick={handleAction}
            className="w-full py-2.5 px-4 text-sm font-semibold text-white wp-gradient rounded-lg transition-all cursor-pointer"
          >
            Upload ZIP
          </button>
        </div>
      )}
    </header>
  );
}
