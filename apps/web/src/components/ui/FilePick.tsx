'use client';

import React, { useRef } from 'react';

interface FilePickProps {
  accept: string;
  multiple?: boolean;
  /** Opens the phone camera instead of the library. */
  capture?: boolean;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  onFiles: (files: File[]) => void;
  children: React.ReactNode;
}

/** A real button (so the keyboard works) in front of a hidden file input. */
export const FilePick: React.FC<FilePickProps> = ({
  accept,
  multiple,
  capture,
  disabled,
  className,
  ariaLabel,
  onFiles,
  children,
}) => {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" disabled={disabled} aria-label={ariaLabel} className={className} onClick={() => ref.current?.click()}>
        {children}
      </button>
      <input
        ref={ref}
        type="file"
        accept={accept}
        multiple={multiple}
        {...(capture ? { capture: 'environment' as const } : {})}
        tabIndex={-1}
        aria-hidden
        className="hidden"
        onChange={(e) => {
          // Copied first: clearing the input also empties its live FileList.
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          if (files.length > 0) onFiles(files);
        }}
      />
    </>
  );
};
