/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { APP_CONFIG } from '../config/appConfig';

interface LogoProps {
  variant?: 'full' | 'symbol';
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

export const Logo: React.FC<LogoProps> = ({
  variant = 'full',
  size = 'md',
  className = '',
}) => {
  const heightClasses = {
    sm: 'h-5',
    md: 'h-7',
    lg: 'h-11',
    xl: 'h-14',
  }[size];

  if (variant === 'symbol') {
    return (
      <img
        src="/assets/brand/favicon.svg"
        alt={APP_CONFIG.name}
        className={`${heightClasses} w-auto shrink-0 ${className}`}
      />
    );
  }

  return (
    <div className={`flex flex-col ${className}`}>
      <img
        src="/assets/brand/wordmark-dark.svg"
        alt={APP_CONFIG.name}
        className={`${heightClasses} w-fit max-w-full object-contain object-left dark:hidden`}
      />
      <img
        src="/assets/brand/wordmark-light.svg"
        alt={APP_CONFIG.name}
        className={`hidden ${heightClasses} w-fit max-w-full object-contain object-left dark:block`}
      />

    </div>
  );
};
