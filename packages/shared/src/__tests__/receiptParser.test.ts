import { describe, expect, it } from 'vitest';
import { parseReceiptText } from '../receiptParser.js';

describe('parseReceiptText OCR heuristics', () => {
  it('Sample 1: Cafe receipt with Subtotal + GST + GRAND TOTAL', () => {
    const text = `
      THIRD WAVE COFFEE ROASTERS
      Indiranagar, Bengaluru
      GSTIN: 29AABCT1234F1Z5
      Date: 28/12/2026
      Cold Brew         240.00
      Croissant         180.00
      Subtotal          420.00
      CGST 2.5%          10.50
      SGST 2.5%          10.50
      GRAND TOTAL     ₹441.00
      Thank you for visiting!
    `;
    const parsed = parseReceiptText(text);
    expect(parsed.merchant).toBe('THIRD WAVE COFFEE ROASTERS');
    expect(parsed.amountMinor).toBe(44100);
  });

  it('Sample 2: Supermarket invoice with Rs. formatting and Total Items line', () => {
    const text = `
      TAX INVOICE
      FRESH MART SUPERMARKET
      Phone: 9876543210
      Total Items: 6
      Milk              Rs. 64.00
      Bread             Rs. 45.00
      Apples            Rs. 210.50
      NET PAYABLE       Rs. 1,319.50
    `;
    const parsed = parseReceiptText(text);
    expect(parsed.merchant).toBe('FRESH MART SUPERMARKET');
    expect(parsed.amountMinor).toBe(131950);
  });

  it('Sample 3: Pharmacy receipt with Amount Payable', () => {
    const text = `
      APOLLO PHARMACY
      Bill No: 88219
      Paracetamol       32.00
      Vitamin D3       248.00
      Amount Payable   280.00
    `;
    const parsed = parseReceiptText(text);
    expect(parsed.merchant).toBe('APOLLO PHARMACY');
    expect(parsed.amountMinor).toBe(28000);
  });

  it('Sample 4: Restaurant bill with TOTAL and INR prefix', () => {
    const text = `
      MTR TIFFIN ROOMS
      Masala Dosa      140.00
      Filter Coffee     50.00
      TOTAL            INR 190.00
    `;
    const parsed = parseReceiptText(text);
    expect(parsed.merchant).toBe('MTR TIFFIN ROOMS');
    expect(parsed.amountMinor).toBe(19000);
  });

  it('Sample 5: Noisy receipt without TOTAL label falls back to largest plausible amount', () => {
    const text = `
      BLUE TOKAI CAFE
      Order ID: 9912837412
      Pour Over         260.00
      Avocado Toast     390.00
      UPI Paid          650.00
    `;
    const parsed = parseReceiptText(text);
    expect(parsed.merchant).toBe('BLUE TOKAI CAFE');
    expect(parsed.amountMinor).toBe(65000);
  });
});
