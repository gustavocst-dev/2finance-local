/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { formatCentsToBRL, parseStringToCents } from '../utils/currency';

interface CurrencyInputProps {
  valueCents: number;
  onChangeCents: (cents: number) => void;
  className?: string;
  placeholder?: string;
  autoFocus?: boolean;
  required?: boolean;
  id?: string;
  name?: string;
  disabled?: boolean;
}

export const CurrencyInput: React.FC<CurrencyInputProps> = ({
  valueCents,
  onChangeCents,
  className = '',
  placeholder = 'R$ 0,00',
  autoFocus = false,
  required = false,
  id,
  name,
  disabled = false,
}) => {
  const [displayValue, setDisplayValue] = useState<string>(
    valueCents > 0 ? formatCentsToBRL(valueCents) : ''
  );

  useEffect(() => {
    // Sincroniza se o valor externo mudar
    if (valueCents === 0 && !displayValue) return;
    const formatted = formatCentsToBRL(valueCents);
    if (parseStringToCents(displayValue) !== valueCents) {
      setDisplayValue(valueCents > 0 ? formatted : '');
    }
  }, [valueCents]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // Permite teclas de navegação, backspace, delete, tab, enter e atalhos de seleção/cópia
    if (
      [
        'Backspace',
        'Delete',
        'Tab',
        'Enter',
        'ArrowLeft',
        'ArrowRight',
        'ArrowUp',
        'ArrowDown',
        'Home',
        'End',
      ].includes(e.key) ||
      e.ctrlKey ||
      e.metaKey
    ) {
      return;
    }

    // Bloqueia expressamente sinais (+, -), notação científica (e, E) e letras
    if (['+', '-', 'e', 'E'].includes(e.key) || !/[\d,\.]/.test(e.key)) {
      e.preventDefault();
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;

    // Se apagou tudo
    if (!raw.trim()) {
      setDisplayValue('');
      onChangeCents(0);
      return;
    }

    // Extrai apenas os dígitos numéricos (máscara de centavos)
    const digitsOnly = raw.replace(/\D/g, '');
    if (!digitsOnly) {
      setDisplayValue('');
      onChangeCents(0);
      return;
    }

    // Interpreta os dígitos como centavos inteiros (ex: "4550" -> 4550 centavos = R$ 45,50)
    const cents = parseInt(digitsOnly, 10);
    const formatted = formatCentsToBRL(cents);
    setDisplayValue(formatted);
    onChangeCents(cents);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text');
    const cents = parseStringToCents(pasted);
    if (cents >= 0) {
      setDisplayValue(formatCentsToBRL(cents));
      onChangeCents(cents);
    }
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      id={id}
      name={name}
      disabled={disabled}
      required={required}
      autoFocus={autoFocus}
      placeholder={placeholder}
      value={displayValue}
      onKeyDown={handleKeyDown}
      onChange={handleChange}
      onPaste={handlePaste}
      className={`num-tabular font-medium transition-colors ${className}`}
    />
  );
};
