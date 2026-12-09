import Foundation
import SQLite3

@main
struct PetDatabaseTests {
    static func require(_ condition: @autoclosure () -> Bool, _ message: String) {
        guard condition() else { fatalError(message) }
    }
    static func main() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent("feifei-db-test-" + UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let file = directory.appendingPathComponent("feifei.sqlite3")
        let latestQuote = #"{"date":20261127,"time":150000,"snap":["上证指数",1000,1000,1020,980,1010,10,1]}"#
        let olderQuote = #"{"date":20261126,"time":150000,"snap":["上证指数",1000,1000,1020,980,1005,5,0.5]}"#
        let archive = try JSONSerialization.jsonObject(with: Data(contentsOf: URL(fileURLWithPath: "data/archive.json"))) as! [[String: Any]]
        let noteId = UUID().uuidString
        require(!archive.isEmpty, "real bundled archive")
        do {
            let db = try PetDatabase(url: file)
            require(db.saveSetting("preferences", value: ["size": 110, "quiet": true]), "write preferences")
            require(db.saveSetting("position", value: ["x": 120, "y": 80]), "write position")
            require(db.saveQuote(code: "000001", asOf: "2026-11-27 15:00:00", body: latestQuote), "write quote")
            require(db.saveQuote(code: "000001", asOf: "2026-11-26 15:00:00", body: olderQuote), "attempt older quote")
            require(!db.saveQuote(code: "bad", asOf: "2026-11-27 15:00:00", body: latestQuote), "reject invalid quote")
            for issue in archive { require(db.saveIssue(issue), "save real issue") }
            require(!db.saveIssue(["status": "draft"]), "reject unpublished issue")
            require(db.saveSetting("preferences", value: ["size": 125, "quiet": false]), "update")
            let note: [String: Any] = ["action":"save", "id":noteId, "content":[
                "question":"什么是利率？", "answer":"资金的价格。", "sources":[["title":"课程参考资料"]]
            ]]
            require(db.learningNotes(note)?.count == 1, "save learning note")
            require(db.learningNotes(note)?.count == 1, "deduplicate learning note")
            require(db.learningNotes(["action":"edit", "id":noteId, "memo":"复习利率"])?.count == 1, "edit learning note")
            var wardrobe = PetWardrobe(["id": "round"])
            require(wardrobe.selected == "round", "old appearance retained")
            require(!wardrobe.choose("lion"), "reject unsynced shape")
            require(wardrobe.choose("lion", synced: true), "sync selected appearance")
            require(wardrobe.choose("flower"), "free shape selectable on Mac")
            require(db.saveSetting("appearance", value: wardrobe.saved), "save theme wardrobe")
        }
        do {
            let db = try PetDatabase(url: file)
            require(db.setting("preferences")?["size"] as? Int == 125, "preferences persisted")
            require(db.setting("position")?["x"] as? Int == 120, "position persisted")
            require(db.quotes(codes: ["000001"]).first?["body"] == latestQuote, "latest quote persisted")
            require(db.issues().count == archive.count, "archive persisted")
            require(db.issues().first?["date"] as? String == archive.first?["date"] as? String, "archive ordered")
            require(db.removeSetting("position"), "reset")
            var wardrobe = PetWardrobe(db.setting("appearance"))
            require(wardrobe.selected == "flower", "theme restored after reopen")
            require(wardrobe.choose("lion"), "synced shape retained after reopen")
            let note = db.learningNotes(["action":"list"])?.first
            require(note?["memo"] as? String == "复习利率", "note persisted after reopen")
            require((note?["content"] as? [String: Any])?["answer"] as? String == "资金的价格。", "note content persisted")
            require(db.learningNotes(["action":"delete", "id":noteId])?.isEmpty == true, "delete learning note")
        }
        let db = try PetDatabase(url: file)
        require(db.setting("position") == nil, "reset persisted")
        require(db.learningNotes(["action":"list"])?.isEmpty == true, "note deletion persisted")
        var handle: OpaquePointer?
        require(sqlite3_open_v2(file.path, &handle, SQLITE_OPEN_READONLY, nil) == SQLITE_OK, "open actual sqlite file")
        defer { sqlite3_close(handle) }
        var stmt: OpaquePointer?
        require(sqlite3_prepare_v2(handle, "SELECT count(*) FROM sqlite_master WHERE type='table' AND name IN ('desktop_settings','market_snapshots','daily_issues')", -1, &stmt, nil) == SQLITE_OK, "read schema")
        defer { sqlite3_finalize(stmt) }
        require(sqlite3_step(stmt) == SQLITE_ROW && sqlite3_column_int(stmt, 0) == 3, "three real tables")
        print("PASS: SQLite settings, market cache, archive and learning notes persist across reopen")
    }
}
