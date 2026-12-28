import ExcelJS from 'exceljs';
import { Router } from 'express';
import type { FilterQuery } from 'mongoose';
import PDFDocument from 'pdfkit';
import {
  BACKUP_SCHEMA_VERSION,
  formatMinorUnits,
  toLocalDateKey,
  transactionsToCsv,
  type CurrencyCode,
} from '@finmanager/shared';
import { AppError } from '../middleware/errorHandler.js';
import { createRequireAuth } from '../middleware/requireAuth.js';
import { BudgetModel, toBudgetDTO } from '../models/Budget.js';
import { CategoryModel, toCategoryDTO } from '../models/Category.js';
import {
  toTransactionDTO,
  TransactionModel,
  type TransactionDocument,
} from '../models/Transaction.js';
import { UserModel } from '../models/User.js';

function formatPdfAmount(minor: number, currency: CurrencyCode): string {
  // PDFKit's built-in Helvetica font uses WinAnsi encoding and lacks the ₹ (U+20B9) glyph.
  return formatMinorUnits(minor, currency).replace(/₹/g, 'Rs. ');
}

export function createExportRouter(jwtAccessSecret: string): Router {
  const router = Router();
  const requireAuth = createRequireAuth(jwtAccessSecret);

  router.use(requireAuth);

  router.get('/:format', async (req, res, next) => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');

      const format = req.params['format'];
      if (format !== 'csv' && format !== 'xlsx' && format !== 'pdf' && format !== 'json') {
        throw new AppError(400, 'INVALID_FORMAT', 'Format must be csv, xlsx, pdf, or json');
      }

      const fromStr = typeof req.query['from'] === 'string' ? req.query['from'] : undefined;
      const toStr = typeof req.query['to'] === 'string' ? req.query['to'] : undefined;

      const txFilter: FilterQuery<TransactionDocument> = { userId, deletedAt: null };
      if (fromStr || toStr) {
        const range: { $gte?: Date; $lte?: Date } = {};
        if (fromStr) range.$gte = new Date(fromStr);
        if (toStr) range.$lte = new Date(toStr);
        txFilter.occurredAt = range;
      }

      const [userDoc, catDocs, txDocs, budgetDocs] = await Promise.all([
        UserModel.findById(userId).lean(),
        CategoryModel.find({ userId, deletedAt: null }).sort({ name: 1 }).lean(),
        TransactionModel.find(txFilter).sort({ occurredAt: -1 }).lean(),
        BudgetModel.find({ userId, deletedAt: null }).lean(),
      ]);

      const categories = catDocs.map((d) => toCategoryDTO(d as unknown as Parameters<typeof toCategoryDTO>[0]));
      const transactions = txDocs.map((d) =>
        toTransactionDTO(d as unknown as Parameters<typeof toTransactionDTO>[0]),
      );
      const budgets = budgetDocs.map((d) => toBudgetDTO(d as unknown as Parameters<typeof toBudgetDTO>[0]));
      const catNames = new Map(categories.map((c) => [c.id, c.name]));
      const currency: CurrencyCode = userDoc?.defaultCurrency ?? 'INR';

      if (format === 'csv') {
        const csv = transactionsToCsv(transactions, categories);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="finmanager-export.csv"');
        res.status(200).send(csv);
        return;
      }

      if (format === 'json') {
        const payload = {
          schemaVersion: BACKUP_SCHEMA_VERSION,
          exportedAt: new Date().toISOString(),
          user: {
            name: userDoc?.name ?? 'User',
            email: userDoc?.email,
            defaultCurrency: currency,
          },
          categories,
          transactions,
          budgets,
          recurringRules: [],
        };
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="finmanager-backup.json"');
        res.status(200).send(JSON.stringify(payload, null, 2));
        return;
      }

      if (format === 'xlsx') {
        const workbook = new ExcelJS.Workbook();
        workbook.creator = 'FinManager';
        workbook.created = new Date();

        const txSheet = workbook.addWorksheet('Transactions');
        txSheet.columns = [
          { header: 'Date', key: 'date', width: 14 },
          { header: 'Type', key: 'type', width: 10 },
          { header: 'Category', key: 'category', width: 20 },
          { header: 'Amount', key: 'amount', width: 16, style: { numFmt: '#,##0.00' } },
          { header: 'Currency', key: 'currency', width: 10 },
          { header: 'Payment Mode', key: 'mode', width: 15 },
          { header: 'Description', key: 'description', width: 34 },
          { header: 'Tags', key: 'tags', width: 24 },
        ];
        txSheet.getRow(1).font = { bold: true };

        for (const tx of transactions) {
          txSheet.addRow({
            date: toLocalDateKey(tx.occurredAt, 'Asia/Kolkata'),
            type: tx.type,
            category: catNames.get(tx.categoryId) ?? 'Uncategorized',
            amount: Number((tx.amountMinor / 100).toFixed(2)),
            currency: tx.currency,
            mode: tx.paymentMode,
            description: tx.description,
            tags: tx.tags.join(', '),
          });
        }

        const buffer = await workbook.xlsx.writeBuffer();
        res.setHeader(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        );
        res.setHeader('Content-Disposition', 'attachment; filename="finmanager-export.xlsx"');
        res.status(200).send(Buffer.from(buffer));
        return;
      }

      // PDF Report
      const doc = new PDFDocument({ margin: 40, size: 'A4' });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => {
        const pdfBuffer = Buffer.concat(chunks);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', 'attachment; filename="finmanager-report.pdf"');
        res.status(200).send(pdfBuffer);
      });

      let totalIncome = 0;
      let totalExpense = 0;
      const byCat = new Map<string, number>();

      for (const tx of transactions) {
        if (tx.type === 'income') {
          totalIncome += tx.amountMinor;
        } else {
          totalExpense += tx.amountMinor;
          byCat.set(tx.categoryId, (byCat.get(tx.categoryId) ?? 0) + tx.amountMinor);
        }
      }

      doc.fontSize(18).font('Helvetica-Bold').text('FinManager Financial Report');
      doc
        .fontSize(10)
        .font('Helvetica')
        .fillColor('#555555')
        .text(
          `Generated ${toLocalDateKey(new Date().toISOString(), 'Asia/Kolkata')} · ${transactions.length} transactions`,
        );

      doc.moveDown(1);
      doc.fillColor('#111111').fontSize(12).font('Helvetica-Bold').text('Summary');
      doc
        .fontSize(10)
        .font('Helvetica')
        .text(`Total Income:  ${formatPdfAmount(totalIncome, currency)}`)
        .text(`Total Expense: ${formatPdfAmount(totalExpense, currency)}`)
        .text(`Net Balance:   ${formatPdfAmount(totalIncome - totalExpense, currency)}`);

      // Category breakdown visual bar chart
      const catBreakdown = Array.from(byCat.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8);

      if (catBreakdown.length > 0 && totalExpense > 0) {
        doc.moveDown(1);
        doc.fontSize(12).font('Helvetica-Bold').text('Category Breakdown');
        doc.moveDown(0.4);

        const maxBarWidth = 220;
        for (const [catId, minor] of catBreakdown) {
          if (doc.y > 750) doc.addPage();
          const name = catNames.get(catId) ?? 'Uncategorized';
          const pct = Math.round((minor / totalExpense) * 1000) / 10;
          const barW = Math.max(4, Math.round((minor / totalExpense) * maxBarWidth));
          const y = doc.y;

          doc
            .fontSize(9)
            .font('Helvetica')
            .fillColor('#222222')
            .text(name, 40, y, { width: 110, ellipsis: true, lineBreak: false });
          doc.rect(155, y + 2, barW, 8).fill('#6366F1');
          doc
            .fillColor('#444444')
            .text(`${formatPdfAmount(minor, currency)} (${pct}%)`, 390, y, {
              width: 165,
              align: 'right',
              lineBreak: false,
            });
          doc.y = y + 18;
        }
      }

      doc.moveDown(1);
      doc.fillColor('#111111').fontSize(12).font('Helvetica-Bold').text('Transactions', 40);
      doc.moveDown(0.4);

      const drawTableHeader = () => {
        const hy = doc.y;
        doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#555555');
        doc.text('Date', 40, hy, { width: 68, lineBreak: false });
        doc.text('Category', 112, hy, { width: 90, lineBreak: false });
        doc.text('Mode', 206, hy, { width: 64, lineBreak: false });
        doc.text('Amount', 274, hy, { width: 96, align: 'right', lineBreak: false });
        doc.text('Description', 380, hy, { width: 175, lineBreak: false });
        doc.moveTo(40, hy + 13).lineTo(555, hy + 13).strokeColor('#DDDDDD').lineWidth(0.5).stroke();
        doc.y = hy + 18;
      };

      drawTableHeader();

      for (const tx of transactions.slice(0, 500)) {
        if (doc.y > 760) {
          doc.addPage();
          drawTableHeader();
        }
        const y = doc.y;
        const cat = catNames.get(tx.categoryId) ?? 'Uncategorized';
        const sign = tx.type === 'income' ? '+' : '-';
        doc.fontSize(8.5).font('Helvetica').fillColor('#222222');
        doc.text(toLocalDateKey(tx.occurredAt, 'Asia/Kolkata'), 40, y, { width: 68, lineBreak: false });
        doc.text(cat, 112, y, { width: 90, ellipsis: true, lineBreak: false });
        doc.text(tx.paymentMode, 206, y, { width: 64, ellipsis: true, lineBreak: false });
        doc
          .fillColor(tx.type === 'income' ? '#047857' : '#BE123C')
          .text(`${sign}${formatPdfAmount(tx.amountMinor, tx.currency)}`, 274, y, {
            width: 96,
            align: 'right',
            lineBreak: false,
          });
        doc
          .fillColor('#333333')
          .text(tx.description || '-', 380, y, { width: 175, ellipsis: true, lineBreak: false });
        doc.y = y + 15;
      }

      if (transactions.length > 500) {
        doc.moveDown(0.5);
        doc
          .fontSize(8.5)
          .fillColor('#666666')
          .text(`Showing latest 500 of ${transactions.length} transactions. Export CSV or Excel for all rows.`, 40);
      }

      doc.end();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
