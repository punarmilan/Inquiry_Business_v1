import React from 'react';

interface GlobalLoadingHostProps {
  active?: boolean;
}

/**
 * Disabled blocking overlay so per-screen Skeleton Shimmer loaders render
 * cleanly without covering the screen with a global spinner/icon.
 */
export const GlobalLoadingHost: React.FC<GlobalLoadingHostProps> = () => null;
