package app.harbor

import android.app.Activity
import android.content.ContentResolver
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import androidx.activity.result.ActivityResult
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

internal object BookFolders {
    private val worker = Executors.newFixedThreadPool(2)
    private const val read = Intent.FLAG_GRANT_READ_URI_PERMISSION

    fun picker() = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
        .addFlags(read or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)

    fun picked(resolver: ContentResolver, invoke: Invoke, result: ActivityResult) {
        val tree = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || tree == null) {
            invoke.resolve(JSObject())
            return
        }
        run(invoke) {
            val id = DocumentsContract.getTreeDocumentId(tree)
            val root = DocumentsContract.buildDocumentUriUsingTree(tree, id)
            val name = resolver.query(root, arrayOf(Document.COLUMN_DISPLAY_NAME), null, null, null)
                ?.use { if (it.moveToFirst()) it.getString(0) else null }
            resolver.takePersistableUriPermission(tree, read)
            JSObject().apply {
                put("uri", tree.toString())
                put("name", name ?: id.substringAfterLast('/').substringAfterLast(':'))
            }
        }
    }

    fun access(resolver: ContentResolver, invoke: Invoke, request: JSONObject) = run(invoke) {
        val uri = Uri.parse(request.getString("uri"))
        require(uri.scheme == "content" && DocumentsContract.isTreeUri(uri))
        val rootId = DocumentsContract.getTreeDocumentId(uri)
        val tree = DocumentsContract.buildTreeDocumentUri(requireNotNull(uri.authority), rootId)
        require(resolver.persistedUriPermissions.any { it.uri == tree && it.isReadPermission })
        if (request.getString("action") == "forgetBookFolder") {
            require(uri == tree)
            resolver.releasePersistableUriPermission(tree, read)
            return@run JSObject()
        }
        val id = if (uri == tree) rootId else DocumentsContract.getDocumentId(uri)
        val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, id)
        val columns = arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE)
        val entries = JSONArray()
        checkNotNull(resolver.query(children, columns, null, null, null)).use { cursor ->
            while (cursor.moveToNext()) {
                val name = cursor.getString(1) ?: continue
                val folder = cursor.getString(2) == Document.MIME_TYPE_DIR
                if (!folder && !name.endsWith(".pdf", true) && !name.endsWith(".epub", true)) continue
                val child = DocumentsContract.buildDocumentUriUsingTree(tree, cursor.getString(0))
                entries.put(JSONObject().apply {
                    put("name", name)
                    put("uri", child.toString())
                    put("isDirectory", folder)
                })
            }
        }
        JSObject().apply { put("entries", entries) }
    }

    private fun run(invoke: Invoke, task: () -> JSObject) {
        worker.execute {
            try {
                invoke.resolve(task())
            } catch (_: Exception) {
                invoke.reject("Cannot access the selected book folder")
            }
        }
    }
}
