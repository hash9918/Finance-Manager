import ExcelJS from 'exceljs';
import { Router } from 'express';
import type { FilterQuery } from 'mongoose';
import PDFDocument from 'pdfkit';
import {
  BACKUP_SCHEMA_VERSION,
  formatMinorUnits,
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
        UserModel.findById(userId),
        CategoryModel.find({ userId, deletedAt: null }).sort({ name: 1 }),
        TransactionModel.find(txFilter).sort({ occurredAt: -1 }),
        BudgetModel.find({ userId, deletedAt: null }),
      ]);

      const categories = catDocs.map(toCategoryDTO);
      const transactions = txDocs.map(toTransactionDTO);
      const budgets = budgetDocs.map(toBudgetDTO);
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
          { header: 'Date', key: 'date', width: 22 },
          { header: 'Type', key: 'type', width: 10 },
          { header: 'Category', key: 'category', width: 18 },
          { header: 'Amount', key: 'amount', width: 16 },
          { header: 'Currency', key: 'currency', width: 10 },
          { header: 'Payment Mode', key: 'mode', width: 14 },
          { header: 'Description', key: 'description', width: 32 },
          { header: 'Tags', key: 'tags', width: 24 },
        ];
        txSheet.getRow(1).font = { bold: true };

        for (const tx of transactions) {
          txSheet.addRow({
            date: tx.occurredAt.slice(0, 10),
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
          `Generated ${new Date().toISOString().slice(0, 10)} · ${transactions.length} transactions`,
        );

      doc.moveDown(1);
      doc.fillColor('#111111').fontSize(12).font('Helvetica-Bold').text('Summary');
      doc
        .fontSize(10)
        .font('Helvetica')
        .text(`Total Income:  ${formatMinorUnits(totalIncome, currency)}`)
        .text(`Total Expense: ${formatMinorUnits(totalExpense, currency)}`)
        .text(`Net Balance:   ${formatMinorUnits(totalIncome - totalExpense, currency)}`);

      // Category breakdown visual bar chart
      const catBreakdown = Array.from(byCat.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8);

      if (catBreakdown.length > 0 && totalExpense > 0) {
        doc.moveDown(1);
        doc.fontSize(12).font('Helvetica-Bold').text('Category Breakdown');
        doc.moveDown(0.4);

        const maxBarWidth = 260;
        for (const [catId, minor] of catBreakdown) {
          const name = catNames.get(catId) ?? 'Uncategorized';
          const pct = Math.round((minor / totalExpense) * 1000) / 10;
          const barW = Math.max(4, Math.round((minor / totalExpense) * maxBarWidth));
          const y = doc.y;

          doc.fontSize(9).font('Helvetica').fillColor('#222222').text(name, 40, y, { width: 110 });
          doc.rect(155, y + 2, barW, 8).fill('#6366F1');
          doc
            .fillColor('#444444')
            .text(`${formatMinorUnits(minor, currency)} (${pct}%)`, 425, y, {
              width: 130,
              align: 'right',
            });
          doc.y = y + 16;
        }
      }

      doc.moveDown(1);
      doc.fillColor('#111111').fontSize(12).font('Helvetica-Bold').text('Transactions');
      doc.moveDown(0.4);

      for (const tx of transactions.slice(0, 200)) {
        if (doc.y > 760) doc.addPage();
        const cat = catNames.get(tx.categoryId) ?? 'Uncategorized';
        const sign = tx.type === 'income' ? '+' : '-';
        doc
          .fontSize(9)
          .font('Helvetica')
          .fillColor('#222222')
          .text(
            `${tx.occurredAt.slice(0, 10)}  |  ${cat}  |  ${tx.paymentMode}  |  ${sign}${formatMinorUnits(tx.amountMinor, tx.currency)}  |  ${tx.description || '-'}`,
          );
      }

      doc.end();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
