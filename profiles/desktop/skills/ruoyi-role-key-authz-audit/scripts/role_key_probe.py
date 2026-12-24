#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""RuoYi/sa-token 角色键只读取证探针。

仅执行 SELECT，并在只读事务中运行；不写库，不输出口令。
依赖：pymysql、PyYAML。
"""

from __future__ import annotations

import argparse
import os
import re
import sys
from urllib.parse import unquote

try:
    import pymysql
except ImportError:
    sys.exit("缺少 pymysql：请在可运行探针的 Python 环境安装 pymysql。")

try:
    import yaml
except ImportError:
    sys.exit("缺少 PyYAML：请在可运行探针的 Python 环境安装 PyYAML。")

PLACEHOLDER_RE = re.compile(r"[$][{]([^}:]+)(?::([^}]*))?[}]")
MYSQL_URL_RE = re.compile(r"^jdbc:(?:p6spy:)?mysql://([^/]+)/([^?]+)")


def expand_placeholders(value, depth=0):
    if not isinstance(value, str):
        return value
    if depth > 10:
        raise ValueError("配置占位符嵌套过深")

    def repl(match):
        name = match.group(1)
        default = match.group(2)
        raw = os.environ.get(name)
        if raw is None:
            raw = default
        if raw is None:
            raise KeyError(name)
        return expand_placeholders(raw, depth + 1)

    return PLACEHOLDER_RE.sub(repl, value)


def iter_nodes(node, path=""):
    if isinstance(node, dict):
        yield path, node
        for key, value in node.items():
            child = f"{path}.{key}" if path else str(key)
            yield from iter_nodes(value, child)
    elif isinstance(node, list):
        for index, value in enumerate(node):
            yield from iter_nodes(value, f"{path}[{index}]")


def find_mysql_datasource(doc):
    candidates = []
    for path, node in iter_nodes(doc):
        url = node.get("url") or node.get("jdbc-url") or node.get("jdbcUrl")
        username = node.get("username", node.get("user"))
        password = node.get("password", node.get("pass"))
        if url and username is not None and password is not None and str(url).startswith("jdbc:"):
            candidates.append((path, node))
    if not candidates:
        raise ValueError("配置中未找到同时含 jdbc url、username、password 的数据源节点")
    for path, node in candidates:
        if "master" in path.lower():
            return path, node
    return candidates[0]


def parse_jdbc(url):
    match = MYSQL_URL_RE.match(url)
    if not match:
        raise ValueError("仅支持 jdbc:mysql://host:port/db?... 形式的 JDBC URL")
    netloc, database = match.groups()
    if "," in netloc:
        raise ValueError("JDBC URL 含多个主机，请改为单一主库地址后重试")
    host, sep, port_text = netloc.rpartition(":")
    if not sep:
        host, port = netloc, 3306
    else:
        host, port = host, int(port_text)
    return host, port, unquote(database)


def show_table(title, columns, rows):
    print()
    print(f"== {title} ==")
    if not rows:
        print("(无记录)")
        return
    print(" | ".join(columns))
    for row in rows:
        print(" | ".join("NULL" if value is None else str(value) for value in row))


def show_set(label, values):
    print(f"{label}: {', '.join(sorted(values)) if values else '(空)'}")


def classify_key(label, key, assigned_raw, assigned_active, catalog_all, catalog_active):
    marks = []
    marks.append("sys_role 存在" if key in catalog_all else "sys_role 未出现")
    marks.append("原始分配命中" if key in assigned_raw else "该账号无原始分配")
    marks.append("有效已分配命中" if key in assigned_active else "不在有效已分配集合")
    if key in catalog_active and key not in assigned_active:
        marks.append("仅在未删除角色目录，未有效分配给该账号")
    if key in assigned_raw and key not in assigned_active:
        marks.append("仅命中已删除角色")
    print(f"{label} {key}: {'; '.join(marks)}")


def main():
    parser = argparse.ArgumentParser(description="RuoYi/sa-token 角色键只读探针（只执行 SELECT）")
    parser.add_argument("--config", required=True, help="当前激活 profile 的 application-*.yml 路径")
    who = parser.add_mutually_exclusive_group(required=True)
    who.add_argument("--user-id", type=int, help="目标 sys_user.user_id")
    who.add_argument("--user-name", help="目标 sys_user.user_name（仅唯一时可用）")
    parser.add_argument("--annotation-key", action="append", default=[], help="后端注解/常量解析后的角色键，可重复")
    parser.add_argument("--frontend-key", action="append", default=[], help="前端角色常量，可重复")
    args = parser.parse_args()

    try:
        with open(args.config, "r", encoding="utf-8") as handle:
            doc = yaml.safe_load(handle)
        node_path, node = find_mysql_datasource(doc)
        url_value = node.get("url") or node.get("jdbc-url") or node.get("jdbcUrl")
        username_value = node.get("username", node.get("user"))
        password_value = node.get("password", node.get("pass"))
        url = expand_placeholders(str(url_value))
        username = expand_placeholders(str(username_value))
        password = expand_placeholders(str(password_value))
        host, port, database = parse_jdbc(url)
    except Exception as exc:
        sys.exit(f"解析数据源配置失败: {type(exc).__name__}: {exc}")

    print(f"配置节点: {node_path}")
    print(f"数据源: {host}:{port}/{database}；用户: {username}；口令: ***")

    conn = None
    try:
        conn = pymysql.connect(
            host=host,
            port=port,
            user=username,
            password=password,
            database=database,
            charset="utf8mb4",
            autocommit=False,
            connect_timeout=8,
            read_timeout=20,
            write_timeout=20,
        )
        with conn.cursor() as cur:
            cur.execute("START TRANSACTION READ ONLY")
            if args.user_id is not None:
                cur.execute("SELECT user_id, user_name FROM sys_user WHERE user_id = %s", (args.user_id,))
                found = cur.fetchall()
            else:
                cur.execute("SELECT user_id, user_name FROM sys_user WHERE user_name = %s", (args.user_name,))
                found = cur.fetchall()
            if not found:
                sys.exit("未在 sys_user 找到目标账号")
            if len(found) > 1:
                ids = ", ".join(str(row[0]) for row in found)
                sys.exit(f"user_name 命中多个账号（user_id: {ids}），请改用 --user-id")
            user_id, user_name = found[0]

            cur.execute(
                "SELECT role_id, role_name, role_key, status, del_flag "
                "FROM sys_role ORDER BY role_id"
            )
            roles = cur.fetchall()

            cur.execute(
                "SELECT r.role_id, r.role_key, r.role_name, r.status, r.del_flag "
                "FROM sys_user_role ur JOIN sys_role r ON r.role_id = ur.role_id "
                "WHERE ur.user_id = %s ORDER BY r.role_id",
                (user_id,),
            )
            assigned_raw_rows = cur.fetchall()

            cur.execute(
                "SELECT r.role_id, r.role_key, r.role_name, r.status, r.del_flag "
                "FROM sys_user_role ur JOIN sys_role r ON r.role_id = ur.role_id "
                "WHERE ur.user_id = %s AND r.del_flag = '0' ORDER BY r.role_id",
                (user_id,),
            )
            assigned_active_rows = cur.fetchall()

            print()
            print(f"目标账号: user_id={user_id}, user_name={user_name}")
            show_table(
                "1) sys_role 全表（原始，不按 del_flag 过滤）",
                ["role_id", "role_name", "role_key", "status", "del_flag"],
                roles,
            )
            show_table(
                "2) 目标账号原始分配（sys_user_role JOIN sys_role，不按 del_flag 过滤；供与用户列表 SQL 对照）",
                ["role_id", "role_key", "role_name", "status", "del_flag"],
                assigned_raw_rows,
            )
            show_table(
                "3) 目标账号有效已分配角色（r.del_flag = '0'；与 selectRolePermissionByUserId 过滤口径对账）",
                ["role_id", "role_key", "role_name", "status", "del_flag"],
                assigned_active_rows,
            )

            catalog_all = {str(row[2]) for row in roles if row[2] is not None}
            catalog_active = {str(row[2]) for row in roles if str(row[4]) == "0" and row[2] is not None}
            assigned_raw = {str(row[1]) for row in assigned_raw_rows if row[1] is not None}
            assigned_active = {str(row[1]) for row in assigned_active_rows if row[1] is not None}

            print()
            print("角色键集合摘要（原始集合不做租户归一；有租户隔离时按实际 mapper 条件解释）:")
            show_set("sys_role 原始 role_key 集合", catalog_all)
            show_set("未删除角色目录 role_key 集合", catalog_active)
            show_set("目标账号原始已分配 role_key 集合", assigned_raw)
            show_set("目标账号有效已分配 role_key 集合", assigned_active)

            if args.annotation_key or args.frontend_key:
                print()
                print("键值对账（脚本只陈述集合归属，不代替代码路径核对）:")
                for raw_key in args.annotation_key:
                    key = raw_key.strip()
                    if key:
                        classify_key("后端注解/常量", key, assigned_raw, assigned_active, catalog_all, catalog_active)
                for raw_key in args.frontend_key:
                    key = raw_key.strip()
                    if key:
                        classify_key("前端常量", key, assigned_raw, assigned_active, catalog_all, catalog_active)
    except SystemExit:
        raise
    except Exception as exc:
        sys.exit(f"只读探针执行失败: {type(exc).__name__}: {exc}")
    finally:
        if conn is not None:
            try:
                conn.rollback()
            finally:
                conn.close()


if __name__ == "__main__":
    main()
