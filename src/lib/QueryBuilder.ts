import { Model, Document, FilterQuery } from 'mongoose';
import { ParsedQs } from 'qs';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface QueryResult<T> {
  data: T[];
  meta: PaginationMeta;
}

const EXCLUDED_FIELDS = ['page', 'limit', 'sort'] as const;
const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 20;
const DEFAULT_SORT = '-createdAt';

/**
 * Fluent builder for applying filtering, sorting, and pagination
 * to any Mongoose model. Chain filter().sort().paginate(), then await exec().
 *
 * Usage:
 *   const result = await new QueryBuilder(User, req.query)
 *     .filter()
 *     .sort()
 *     .paginate()
 *     .exec();
 *   return successResponse(res, result.data, result.meta);
 */
export class QueryBuilder<T extends Document> {
  private readonly model: Model<T>;
  private readonly rawQuery: ParsedQs;
  private filterQuery: FilterQuery<T> = {};
  private sortQuery: string = DEFAULT_SORT;
  private page = 1;
  private limit = DEFAULT_LIMIT;

  constructor(model: Model<T>, rawQuery: ParsedQs) {
    this.model = model;
    this.rawQuery = rawQuery;
  }

  /**
   * Strips pagination/sort keys and applies the rest as MongoDB filters.
   * Supports range operators via bracket notation: ?weight[gte]=5&weight[lte]=10
   */
  filter(): this {
    const queryObj: Record<string, unknown> = { ...this.rawQuery };
    EXCLUDED_FIELDS.forEach((field) => delete queryObj[field]);

    // Convert operators: gte, gt, lte, lt, in → $gte, $gt, $lte, $lt, $in
    const queryStr = JSON.stringify(queryObj).replace(
      /\b(gt|gte|lt|lte|in)\b/g,
      (match) => `$${match}`,
    );
    this.filterQuery = JSON.parse(queryStr) as FilterQuery<T>;
    return this;
  }

  /**
   * Applies sort from ?sort=-createdAt,name (comma-separated, leading dash = desc).
   * Falls back to -createdAt if not provided.
   */
  sort(): this {
    if (typeof this.rawQuery.sort === 'string' && this.rawQuery.sort) {
      this.sortQuery = this.rawQuery.sort.split(',').join(' ');
    }
    return this;
  }

  /**
   * Reads ?page and ?limit. Clamps limit to [1, MAX_LIMIT].
   */
  paginate(): this {
    const page = Number(this.rawQuery.page);
    const limit = Number(this.rawQuery.limit);
    this.page = Number.isInteger(page) && page > 0 ? page : 1;
    this.limit =
      Number.isInteger(limit) && limit > 0
        ? Math.min(limit, MAX_LIMIT)
        : DEFAULT_LIMIT;
    return this;
  }

  /**
   * Executes the data query and a parallel count query, returns both
   * the result array and the pagination meta.
   */
  async exec(): Promise<QueryResult<T>> {
    const skip = (this.page - 1) * this.limit;

    const [data, total] = await Promise.all([
      this.model
        .find(this.filterQuery)
        .sort(this.sortQuery)
        .skip(skip)
        .limit(this.limit),
      this.model.countDocuments(this.filterQuery),
    ]);

    return {
      data,
      meta: {
        page: this.page,
        limit: this.limit,
        total,
        totalPages: Math.ceil(total / this.limit),
      },
    };
  }
}
