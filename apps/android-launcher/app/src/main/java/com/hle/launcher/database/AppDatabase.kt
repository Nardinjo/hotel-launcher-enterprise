package com.hle.launcher.database

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.Upsert
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import kotlinx.coroutines.flow.Flow

/** Small key/value store for launcher configuration that must survive reboots and app updates. */
@Entity(tableName = "config")
data class ConfigEntry(
    @PrimaryKey val key: String,
    val value: String,
    val updatedAt: Long,
)

@Dao
interface ConfigDao {
    @Query("SELECT value FROM config WHERE `key` = :key")
    fun observe(key: String): Flow<String?>

    @Query("SELECT value FROM config WHERE `key` = :key")
    suspend fun get(key: String): String?

    @Upsert
    suspend fun put(entry: ConfigEntry)

    @Query("DELETE FROM config WHERE `key` = :key")
    suspend fun delete(key: String)
}

/** A viewing session or app launch waiting to be uploaded. */
@Entity(tableName = "usage_events")
data class UsageEventEntry(
    @PrimaryKey val id: String,
    val kind: String,
    val subject: String,
    val label: String,
    val startedAt: Long,
    val seconds: Int,
)

@Dao
interface UsageDao {
    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun insert(entry: UsageEventEntry)

    @Query("SELECT * FROM usage_events ORDER BY startedAt ASC LIMIT :limit")
    suspend fun oldest(limit: Int): List<UsageEventEntry>

    @Query("DELETE FROM usage_events WHERE id IN (:ids)")
    suspend fun delete(ids: List<String>)

    @Query("SELECT COUNT(*) FROM usage_events")
    suspend fun count(): Int

    /** Keeps the newest `keep` events when the TV has been offline for a long time. */
    @Query("DELETE FROM usage_events WHERE id NOT IN (SELECT id FROM usage_events ORDER BY startedAt DESC LIMIT :keep)")
    suspend fun trim(keep: Int)
}

@Database(entities = [ConfigEntry::class, UsageEventEntry::class], version = 2, exportSchema = true)
abstract class AppDatabase : RoomDatabase() {
    abstract fun configDao(): ConfigDao
    abstract fun usageDao(): UsageDao

    companion object {
        /** Phase 15: usage events queued for upload. */
        val MIGRATION_1_2 = object : Migration(1, 2) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    "CREATE TABLE IF NOT EXISTS `usage_events` (`id` TEXT NOT NULL, `kind` TEXT NOT NULL, `subject` TEXT NOT NULL, " +
                        "`label` TEXT NOT NULL, `startedAt` INTEGER NOT NULL, `seconds` INTEGER NOT NULL, PRIMARY KEY(`id`))",
                )
            }
        }

        fun build(context: Context): AppDatabase =
            Room.databaseBuilder(context.applicationContext, AppDatabase::class.java, "hotel-launcher.db")
                .addMigrations(MIGRATION_1_2)
                .build()
    }
}
