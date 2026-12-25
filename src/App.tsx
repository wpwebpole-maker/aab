/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';
import { ConverterWorkspace } from './components/ConverterWorkspace';
import { Footer } from './components/Footer';
import { HeroIntro } from './components/HeroIntro';
import { HowItWorksSection, SpecificationsSection } from './components/HowItWorksAndSpecs';
import { Navbar } from './components/Navbar';
import { createSampleAppZip } from './lib/aabConverter';

export default function App() {
  const [sampleFile, setSampleFile] = useState<File | null>(null);
  const [isLoadingSample, setIsLoadingSample] = useState(false);

  const scrollToConverter = () => {
    const el = document.getElementById('converter');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleLoadSampleZip = async () => {
    setIsLoadingSample(true);
    try {
      const file = await createSampleAppZip();
      setSampleFile(file);
      scrollToConverter();
    } finally {
      setIsLoadingSample(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      <Navbar onJumpToUpload={scrollToConverter} />

      <main className="flex-1">
        <HeroIntro
          onStartConverting={scrollToConverter}
          onTrySampleZip={handleLoadSampleZip}
          isLoadingSample={isLoadingSample}
        />

        <HowItWorksSection />

        <ConverterWorkspace
          externalFileRequest={sampleFile}
          onExternalFileConsumed={() => setSampleFile(null)}
          onRequestSampleZip={handleLoadSampleZip}
          isLoadingSample={isLoadingSample}
        />

        <SpecificationsSection />
      </main>

      <Footer />
    </div>
  );
}
