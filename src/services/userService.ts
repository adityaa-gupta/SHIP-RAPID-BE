import { ParsedQs } from 'qs';
import { User, IUser } from '../models/userModel';
import { QueryBuilder, QueryResult } from '../lib/QueryBuilder';

class UserService {
  async getAllUsers(query: ParsedQs): Promise<QueryResult<IUser>> {
    return new QueryBuilder(User, query).filter().sort().paginate().exec();
  }
}

export default new UserService();
