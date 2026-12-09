import Foundation
import SQLite3

struct PetWardrobe {
    static let looks = [
        ("small", "小小猪"), ("round", "圆滚滚猪"), ("large", "大肥猪"),
        ("flower", "花环猪"), ("orange", "橘子猪"), ("lion", "狮子猪")
    ]
    static let names = Dictionary(uniqueKeysWithValues: looks)
    private(set) var selected: String
    private(set) var unlocked: Set<String>

    init(_ saved: [String: Any]? = nil, legacy: String? = nil) {
        let id = saved?["id"] as? String ?? legacy ?? "small"
        selected = Self.names[id] == nil ? "small" : id
        unlocked = Set((saved?["unlocked"] as? [String] ?? []).filter { Self.names[$0] != nil })
        unlocked.formUnion(["small", "flower", selected])
    }

    mutating func choose(_ id: String, synced: Bool = false) -> Bool {
        guard Self.names[id] != nil, synced || unlocked.contains(id) else { return false }
        unlocked.insert(id)
        selected = id
        return true
    }

    var saved: [String: Any] { ["id": selected, "unlocked": unlocked.sorted()] }
}

/// On-device data. No account passwords, tokens or API keys are stored here.
final class PetDatabase {
    private var db: OpaquePointer?
    private static let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

    enum Failure: Error { case open, schema }

    init(url: URL) throws {
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        guard sqlite3_open_v2(url.path, &db, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_FULLMUTEX, nil) == SQLITE_OK else {
            sqlite3_close(db); db = nil; throw Failure.open
        }
        sqlite3_busy_timeout(db, 2000)
        let schema = """
        CREATE TABLE IF NOT EXISTS desktop_settings (
          setting_key TEXT PRIMARY KEY,
          value_json TEXT NOT NULL CHECK(json_valid(value_json)),
          updated_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS market_snapshots (
          code TEXT PRIMARY KEY,
          as_of TEXT NOT NULL,
          response_body TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS daily_issues (
          issue_date TEXT PRIMARY KEY,
          generated_at TEXT NOT NULL,
          payload_json TEXT NOT NULL CHECK(json_valid(payload_json)),
          updated_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS learning_notes (
          id TEXT PRIMARY KEY,
          content_json TEXT NOT NULL CHECK(json_valid(content_json)),
          memo TEXT NOT NULL DEFAULT '',
          created_at INTEGER NOT NULL DEFAULT(CAST(strftime('%s','now') AS INTEGER))
        );
        """
        guard sqlite3_exec(db, schema, nil, nil, nil) == SQLITE_OK else {
            sqlite3_close(db); db = nil; throw Failure.schema
        }
        try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: url.path)
    }

    deinit { sqlite3_close(db) }

    private func statement(_ sql: String, _ values: [String], _ run: (OpaquePointer) -> Bool) -> Bool {
        guard let db else { return false }
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK, let stmt else { return false }
        defer { sqlite3_finalize(stmt) }
        for (index, value) in values.enumerated() {
            guard sqlite3_bind_text(stmt, Int32(index + 1), value, -1, Self.transient) == SQLITE_OK else { return false }
        }
        return run(stmt)
    }

    @discardableResult private func write(_ sql: String, _ values: [String]) -> Bool {
        statement(sql, values) { sqlite3_step($0) == SQLITE_DONE }
    }
    private func read(_ sql: String, _ values: [String] = [], columns: Int = 1) -> [[String]] {
        var rows: [[String]] = []
        _ = statement(sql, values) { stmt in
            while sqlite3_step(stmt) == SQLITE_ROW {
                rows.append((0..<columns).map { i in
                    sqlite3_column_text(stmt, Int32(i)).map { String(cString: $0) } ?? ""
                })
            }
            return true
        }
        return rows
    }
    private func encode(_ value: Any) -> String? {
        guard JSONSerialization.isValidJSONObject(value),
              let data = try? JSONSerialization.data(withJSONObject: value),
              data.count <= 2_000_000 else { return nil }
        return String(data: data, encoding: .utf8)
    }
    private func decode(_ text: String) -> [String: Any]? {
        (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any]
    }

    @discardableResult func saveSetting(_ key: String, value: [String: Any]) -> Bool {
        guard let json = encode(value), json.utf8.count < 100_000 else { return false }
        return write("INSERT INTO desktop_settings VALUES(?,?,CAST(strftime('%s','now') AS INTEGER)) ON CONFLICT(setting_key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at", [key, json])
    }
    func setting(_ key: String) -> [String: Any]? {
        read("SELECT value_json FROM desktop_settings WHERE setting_key=?", [key]).first?.first.flatMap(decode)
    }
    @discardableResult func removeSetting(_ key: String) -> Bool {
        write("DELETE FROM desktop_settings WHERE setting_key=?", [key])
    }

    @discardableResult func saveQuote(code: String, asOf: String, body: String) -> Bool {
        guard code.range(of: #"^\d{6}$"#, options: .regularExpression) != nil,
              asOf.range(of: #"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$"#, options: .regularExpression) != nil,
              body.utf8.count < 100_000, body.contains("\"snap\"") else { return false }
        return write("INSERT INTO market_snapshots VALUES(?,?,?,CAST(strftime('%s','now') AS INTEGER)) ON CONFLICT(code) DO UPDATE SET as_of=excluded.as_of,response_body=excluded.response_body,updated_at=excluded.updated_at WHERE excluded.as_of >= market_snapshots.as_of", [code, asOf, body])
    }

    func quotes(codes: [String]) -> [[String: String]] {
        codes.compactMap { code in
            guard let body = read("SELECT response_body FROM market_snapshots WHERE code=?", [code]).first?.first else { return nil }
            return ["code": code, "body": body, "cached": "1", "local": "1"]
        }
    }

    @discardableResult func saveIssue(_ issue: [String: Any]) -> Bool {
        guard let day = issue["date"] as? String,
              day.range(of: #"^\d{4}-\d{2}-\d{2}$"#, options: .regularExpression) != nil,
              let generated = issue["generatedAt"] as? String,
              generated.hasPrefix(day), generated.count <= 40,
              issue["status"] as? String == "published",
              let editions = issue["editions"] as? [String: Any],
              !editions.isEmpty, let json = encode(issue) else { return false }
        return write("INSERT INTO daily_issues VALUES(?,?,?,CAST(strftime('%s','now') AS INTEGER)) ON CONFLICT(issue_date) DO UPDATE SET generated_at=excluded.generated_at,payload_json=excluded.payload_json,updated_at=excluded.updated_at WHERE excluded.generated_at >= daily_issues.generated_at", [day, generated, json])
    }

    func issues() -> [[String: Any]] {
        read("SELECT payload_json FROM daily_issues ORDER BY issue_date DESC").compactMap { $0.first.flatMap(decode) }
    }

    func learningNotes(_ payload: [String: Any]) -> [[String: Any]]? {
        let action = payload["action"] as? String
        if action != "list" {
            guard let id = payload["id"] as? String, UUID(uuidString: id) != nil else { return nil }
            switch action {
            case "save":
                guard let content = payload["content"] as? [String: Any],
                      let question = content["question"] as? String, (1...600).contains(question.utf16.count),
                      let answer = content["answer"] as? String, (1...2200).contains(answer.utf16.count),
                      let json = encode(content), json.utf8.count <= 24_000,
                      write("""
                          INSERT INTO learning_notes(id,content_json) SELECT ?,?
                          WHERE (SELECT COUNT(*) FROM learning_notes)<100
                          ON CONFLICT(id) DO NOTHING
                          """, [id, json]),
                      !read("SELECT id FROM learning_notes WHERE id=?", [id]).isEmpty else { return nil }
            case "edit":
                guard let memo = payload["memo"] as? String, memo.utf16.count <= 500,
                      write("UPDATE learning_notes SET memo=? WHERE id=?", [memo, id]) else { return nil }
            case "delete":
                guard write("DELETE FROM learning_notes WHERE id=?", [id]) else { return nil }
            default: return nil
            }
        }
        return read("""
            SELECT id,content_json,memo,created_at FROM learning_notes ORDER BY created_at DESC,rowid DESC
            """, columns: 4).compactMap { row in
            guard let content = decode(row[1]) else { return nil }
            return ["id": row[0], "content": content, "memo": row[2], "createdAt": (Double(row[3]) ?? 0) * 1000]
        }
    }
}
