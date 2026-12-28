import mongoose, { Schema, type Document } from 'mongoose';
import { ulid } from 'ulid';
import type { Category, CategoryType } from '@finmanager/shared';

export interface CategoryDocument extends Document<string> {
  _id: string;
  userId: string;
  name: string;
  icon: string;
  color: string;
  type: CategoryType;
  isDefault: boolean;
  serverSeq: number;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const categorySchema = new Schema<CategoryDocument>(
  {
    _id: {
      type: String,
      default: () => ulid(),
    },
    userId: {
      type: String,
      required: true,
      index: true,
      ref: 'User',
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    icon: {
      type: String,
      required: true,
      default: 'Tag',
    },
    color: {
      type: String,
      required: true,
      default: '#6366F1',
    },
    type: {
      type: String,
      enum: ['expense', 'income', 'both'],
      required: true,
      default: 'expense',
    },
    isDefault: {
      type: Boolean,
      required: true,
      default: false,
    },
    serverSeq: {
      type: Number,
      required: true,
      default: 0,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

categorySchema.index({ userId: 1, deletedAt: 1, name: 1 });
categorySchema.index({ userId: 1, serverSeq: 1 });

export const CategoryModel = mongoose.model<CategoryDocument>('Category', categorySchema);

export function toCategoryDTO(doc: CategoryDocument): Category {
  return {
    id: doc._id,
    userId: doc.userId,
    name: doc.name,
    icon: doc.icon,
    color: doc.color,
    type: doc.type,
    isDefault: doc.isDefault,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
    deletedAt: doc.deletedAt ? doc.deletedAt.toISOString() : null,
  };
}
